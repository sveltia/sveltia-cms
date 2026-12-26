import { backend } from '$lib/services/backends';
import { isBranchOverridden } from '$lib/services/backends/branch-selection';
import { skipCIConfigured } from '$lib/services/backends/git/shared/integration';
import { cmsConfig } from '$lib/services/config';
import { canShowPreviewLinks } from '$lib/services/config/preview-links';
import {
  deployments,
  isDeploySettled,
  productionSHA,
  requestedRebuild,
  trackSiteBuild,
} from '$lib/services/deployments';
import {
  DEPLOY_TTL,
  REBUILD_LOOKUP_TIMEOUT,
  UNKNOWN_GRACE_DURATION,
} from '$lib/services/deployments/constants';
import { keepSiteURL, stopIgnoring } from '$lib/services/deployments/rebuild';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createDerivedState } from '$lib/services/utils/state.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';

/**
 * @import { BackendService, DeployStatus, DeployTarget } from '$lib/types/private';
 */

/**
 * Report what the lookup is doing while dev mode is on. The requests it makes are ordinary API
 * calls, indistinguishable from the rest in the network panel, so a preview that never appears is
 * otherwise hard to trace.
 * @param {string} message What happened.
 * @param {any | (() => any)} [detail] Supporting detail, or a function returning it when working
 * that out costs more than reading a variable. Nothing is evaluated while dev mode is off.
 */
const report = (message, detail) => {
  if (!prefs.devModeEnabled) {
    return;
  }

  // eslint-disable-next-line no-console
  console.info(
    `deployPreview: ${message}`,
    (typeof detail === 'function' ? detail() : detail) ?? '',
  );
};

/**
 * Incremented whenever an in-flight resolution should be discarded, which happens when polling
 * stops. The shared request helper takes no abort signal, so the response is dropped on arrival
 * instead of the request being cancelled.
 */
let currentToken = 0;
/**
 * Incremented as each resolution starts. Two can be in flight at once — a scheduled check and the
 * manual re-check, say — and the one that started later is the more authoritative, so an older
 * response is dropped rather than allowed to land on top of it.
 */
let runCount = 0;

/**
 * Discard whatever resolution is in flight, so its result doesn’t land in the store after the view
 * that asked for it is gone.
 */
export const cancelDeployResolution = () => {
  currentToken += 1;
};

/**
 * Collect the commits worth looking up: the head of the configured branch, which the production
 * site is built from, and the head of every open Editorial Workflow pull request.
 * @returns {DeployTarget[]} Targets, without duplicates.
 */
export const getDeployTargets = () => {
  const branch = backend.current?.repository?.branch ?? '';
  /** @type {DeployTarget[]} */
  const targets = [];
  const seen = new Set();
  const prodSHA = productionSHA.current;

  if (prodSHA) {
    const rebuild = requestedRebuild.current;

    // The head of another branch is only a preview: the production site isn’t built from it
    if (isBranchOverridden()) {
      targets.push({ sha: prodSHA, branch, kind: 'preview' });
    } else {
      targets.push({
        sha: prodSHA,
        branch,
        kind: 'production',
        ...(rebuild?.sha === prodSHA ? { ignoredIds: rebuild.ignoredIds } : {}),
      });
    }

    seen.add(prodSHA);
  }

  allUnpublishedEntries.current.forEach(({ workflow: { pullRequest } }) => {
    const { number, headSHA, branch: prBranch } = pullRequest;

    // An Open Authoring draft with no number is a branch in the contributor’s fork that nothing
    // has been opened for, so there’s no pull request for the service to have built a preview of.
    // Its head is on record all the same, so a save can tell whether the branch has moved. A draft
    // whose pull request was closed keeps its number and is still asked about, which costs one
    // lookup that finds nothing: the state isn’t on record to tell the two apart.
    // A contributor’s pull request, once opened, is asked about like any other: a service set up to
    // build pull requests from forks does build it, and the commit is reachable from the configured
    // repository because a fork shares its parent’s object store
    if (number === undefined || !headSHA || seen.has(headSHA)) {
      return;
    }

    targets.push({ sha: headSHA, branch: prBranch, kind: 'preview' });
    seen.add(headSHA);
  });

  return targets;
};

/**
 * The commits worth looking up, recomputed whenever the branch head moves or the open pull requests
 * change — which is what a save does. Anything watching the deploy state uses this rather than
 * calling {@link getDeployTargets} once, so a commit made during the session is picked up.
 * @type {{ readonly current: DeployTarget[] }}
 */
export const deployTargets = createDerivedState(() => getDeployTargets());

/**
 * Whether it’s worth asking the backend about deployments at all. There’s nothing to look up when
 * the service can’t report one. Preview links being turned off everywhere (see
 * {@link canShowPreviewLinks}) isn’t enough on its own: with `skip_ci` configured, the answer also
 * tells the Publish Changes button whether the last commit ever went out, which is worth a request
 * even when no link is shown for it.
 * @returns {boolean} Result.
 */
export const canResolveDeployments = () => {
  const showLinks = canShowPreviewLinks({ config: cmsConfig.current });

  return (showLinks || skipCIConfigured.current) && !!backend.current?.fetchDeployments;
};

/**
 * Whether the recorded deployment is recent enough to reuse.
 * @param {DeployStatus} [status] Recorded deployment.
 * @returns {boolean} Result.
 */
const isFresh = (status) =>
  !!status && status.state !== 'checking' && Date.now() - status.checkedTime < DEPLOY_TTL;

/**
 * Record that the given commits are about to be looked up. Only a commit with no result yet is
 * marked; re-checking a known one in the background shouldn’t flip the UI back to a loading state
 * on every poll.
 * @param {DeployTarget[]} targets Commits about to be looked up.
 */
const markChecking = (targets) => {
  const map = deployments.current;

  /** @type {Record<string, DeployStatus>} */
  const additions = Object.fromEntries(
    targets
      .filter(({ sha }) => !map[sha])
      .map(({ sha }) => [sha, /** @type {DeployStatus} */ ({ state: 'checking', checkedTime: 0 })]),
  );

  // Leave the state alone when there’s nothing to add, so readers aren’t woken for nothing — an
  // effect that took its reading while polling started would otherwise re-run on every lookup
  if (Object.keys(additions).length) {
    deployments.current = { ...map, ...additions };
  }
};

/**
 * Mark a result of the production commit as provisional for a while if only a job not named like a
 * deployment has finished. A CI workflow can build the site in one job and deploy it in the next,
 * which isn’t reported until the first is done, so stopping there would miss the deployment. The
 * mark is dropped once the time is up, rather than compared with the clock by each reader, so that
 * everything waiting for the deployment stops on the same result.
 * @param {DeployTarget} target Commit looked up.
 * @param {DeployStatus} status Result.
 * @returns {DeployStatus} Result with the mark, if it applies.
 */
const markProvisional = ({ sha, kind }, status) => {
  const { state, recognized } = status;

  if (kind !== 'production' || recognized !== false || (state !== 'ready' && state !== 'error')) {
    return status;
  }

  const now = Date.now();

  const provisionalUntil =
    deployments.current[sha]?.provisionalUntil ?? now + UNKNOWN_GRACE_DURATION;

  return now < provisionalUntil ? { ...status, provisionalUntil } : status;
};

/**
 * Look one commit up afresh to learn which runs have finished for it, without recording the result.
 * A run found running again is left out, and is no longer ignored. A failure is only reported, and
 * the IDs already on record are returned on their own, so it can’t get in the way of a deployment;
 * neither can a slow answer, which isn’t waited for beyond {@link REBUILD_LOOKUP_TIMEOUT}.
 * They’re also added to a successful answer, as a backend leaves out a source it couldn’t read
 * instead of failing.
 * @param {string} sha Commit SHA.
 * @returns {Promise<string[]>} IDs of the finished candidates.
 */
export const fetchFinishedDeploymentIds = async (sha) => {
  const recorded = deployments.current[sha]?.finishedIds ?? [];
  /** @type {PromiseWithResolvers<undefined>} */
  const { promise: timeout, resolve: giveUp } = Promise.withResolvers();
  const timer = globalThis.setTimeout(() => giveUp(undefined), REBUILD_LOOKUP_TIMEOUT);

  try {
    const results = await Promise.race([
      /** @type {BackendService} */ (backend.current).fetchDeployments?.(
        getDeployTargets().filter((target) => target.sha === sha),
      ),
      timeout,
    ]);

    const { finishedIds = [], restartedIds = [] } = results?.[sha] ?? {};

    stopIgnoring(sha, restartedIds);

    return [...new Set([...recorded, ...finishedIds])].filter((id) => !restartedIds.includes(id));
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to fetch the deployment info.', ex);

    return recorded;
  } finally {
    globalThis.clearTimeout(timer);
  }
};

/**
 * Record that a lookup is about to happen for any commit nothing is known about yet. This runs
 * synchronously, so the control reports the wait from the moment a save moves the tracked commit
 * rather than showing a live site link until the first result lands.
 */
export const markLookupPending = () => {
  markChecking(getDeployTargets());
};

/**
 * Ask the backend for the deployment status of every tracked commit and record the results. A
 * failure is reported as an unknown state rather than thrown, because a missing deploy preview
 * shouldn’t stop the user from editing.
 * @param {object} [options] Options.
 * @param {boolean} [options.force] Whether to re-query a commit whose deployment is still fresh.
 * @param {boolean} [options.pendingOnly] Whether to look only at commits whose build hasn’t
 * finished. Used by the re-check loop, which would otherwise keep asking about every commit on the
 * board just because one of them is still building, and which ignores the freshness window because
 * re-reading is the point. A commit with nothing reported against it is the exception: it’s looked
 * up only once the window has passed.
 * @returns {Promise<void>}
 */
export const resolveDeployments = async ({ force = false, pendingOnly = false } = {}) => {
  if (!canResolveDeployments()) {
    report(
      'not looking anything up: the backend can’t report deployments, or preview links are off',
    );

    return;
  }

  // Guaranteed by the check above
  const fetchDeployments = /** @type {NonNullable<BackendService['fetchDeployments']>} */ (
    backend.current?.fetchDeployments
  );

  const cached = deployments.current;

  const targets = getDeployTargets().filter(({ sha }) => {
    if (force) {
      return true;
    }

    const state = cached[sha]?.state;

    // A finished build won’t change on its own; only a forced re-check looks at one again.
    // Anything else still settling is re-read however recently it was seen — noticing a change is
    // the whole reason the loop is running, so treating a recent answer as good enough would
    // throttle the checks to the freshness window and leave the interval doing nothing
    if (pendingOnly && state !== 'unknown') {
      return !isDeploySettled(cached[sha]);
    }

    // A commit concluded as `unknown` has already had its grace period, and a board can hold many
    // of them. A status posted late is still noticed, but asking once per freshness window is
    // enough for that
    return !isFresh(cached[sha]);
  });

  if (!targets.length) {
    report('nothing to look up', () => ({ tracked: getDeployTargets(), known: cached }));

    return;
  }

  report('looking up', targets);

  const token = currentToken;

  runCount += 1;

  const run = runCount;

  markChecking(targets);

  /** @type {Record<string, DeployStatus>} */
  let results;

  try {
    results = await fetchDeployments(targets);
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to fetch the deployment info.', ex);

    // A failed request tells nothing about a build already on record, so that is left as it is, and
    // a running one is looked up again on the next check
    results = Object.fromEntries(
      targets
        .filter(({ sha }) => ['checking', 'unknown'].includes(cached[sha]?.state ?? 'unknown'))
        .map(({ sha }) => [sha, { state: 'unknown', checkedTime: Date.now() }]),
    );
  }

  if (token !== currentToken) {
    report('discarding a result that arrived after the lookup was cancelled', results);

    return;
  }

  if (run !== runCount) {
    report('discarding a result that a later lookup has superseded', results);

    return;
  }

  targets.forEach((target) => {
    if (results[target.sha]) {
      results[target.sha] = keepSiteURL(target, markProvisional(target, results[target.sha]));
    }
  });

  targets.forEach(({ sha }) => {
    stopIgnoring(sha, results[sha]?.restartedIds);
  });

  report('resolved', results);
  deployments.current = { ...deployments.current, ...results };
};

/**
 * Resolve the head commit of the configured branch, which the production site is built from.
 * @returns {Promise<void>}
 */
export const refreshProductionSHA = async () => {
  const fetchBranchHeadSHA = backend.current?.fetchBranchHeadSHA;

  if (!fetchBranchHeadSHA) {
    return;
  }

  try {
    const sha = (await fetchBranchHeadSHA()) ?? '';

    report('tracking the branch head', sha);
    productionSHA.current = sha;
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to fetch the branch head commit.', ex);
  }
};

/**
 * Refresh the head commit of the configured branch after a pull request has been merged into it,
 * and have the toolbar follow its build. Nothing is followed when the head is still the same, e.g.
 * because it couldn’t be read, or the finished build of the previous commit would be reported as
 * the merged change being live.
 * @param {string} previousSHA Head commit as of just before the merge. A merge can take minutes,
 * and the check for remote changes may have moved the head to the merge commit by the time it
 * returns, so the current head can’t be taken for the previous one here.
 * @returns {Promise<void>}
 */
export const followMergedCommit = async (previousSHA) => {
  await refreshProductionSHA();

  if (productionSHA.current !== previousSHA) {
    trackSiteBuild(true);
  }
};

/**
 * Look the production deployment target up and resolve whatever is known so far. Called once the
 * user is signed in and the content has been loaded.
 *
 * The caller doesn’t await this, so nothing may escape: an unexpected failure would otherwise
 * surface as an unhandled rejection rather than something anyone can act on. The deploy state is a
 * convenience, and losing it shouldn’t be louder than that.
 * @param {object} [options] Options.
 * @param {string} [options.head] Head commit of the configured branch, if it has just been
 * resolved along with the content, so it isn’t fetched again.
 * @returns {Promise<void>}
 */
export const initDeployments = async ({ head } = {}) => {
  try {
    if (head && backend.current?.fetchBranchHeadSHA) {
      report('tracking the branch head', head);
      productionSHA.current = head;
    } else {
      await refreshProductionSHA();
    }

    await resolveDeployments();

    // The CMS may have been reloaded right after a save, so a build still running is followed
    const { state, othersPending } = deployments.current[productionSHA.current] ?? {};

    if (state === 'pending' || othersPending) {
      trackSiteBuild(true);
    }
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to look up the deployment info.', ex);
  }
};
