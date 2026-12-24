import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { DeployStatus, PublishHint } from '$lib/types/private';
 */

/**
 * @typedef {object} RebuildRequest
 * @property {string} sha Commit SHA.
 * @property {string[]} ignoredIds IDs of the runs to disregard while they’re finished.
 * @property {number} time When the request was made, as a Unix timestamp in milliseconds.
 */

/**
 * Deployments reported by the CI/CD provider connected to the Git backend, keyed by commit SHA.
 * They’re kept here rather than on the pull request objects, because a pull request is rebuilt on
 * every status change while a deployment is refreshed on its own schedule.
 * @type {{ current: Record<string, DeployStatus> }}
 */
export const deployments = createRawState({});

/**
 * Head commit of the configured branch, which is what the production site is built from. It’s
 * refreshed after every commit, so the UI can tell whether the user’s own change is live yet.
 */
export const productionSHA = createRawState('');

/**
 * What the last commit is expected to have done, worked out without asking the CI/CD provider. See
 * {@link setLastCommitPublishHint}.
 * @type {{ current: PublishHint }}
 */
export const lastCommitPublishHint = createRawState({ published: true, time: 0 });

/**
 * Whether the automatic re-checks gave up on a pending build, in which case the UI offers a manual
 * re-check instead.
 */
export const deployPollTimedOut = createRawState(false);

/**
 * Whether the toolbar follows the build of the production site because of a change made in this
 * session. See `services/deployments/site.js` for what it reports.
 */
export const siteBuildTracked = createRawState(false);

/**
 * The last time the user asked for the production commit to be deployed again. The rebuild runs on
 * the same commit, so the runs that had already finished, listed in `ignoredIds`, must not speak
 * for the new one. It applies for as long as that commit is the head. A run found to have been
 * started again under its old ID is taken off the list. The `time` only identifies the request, so
 * that a second one is noticed.
 * @type {{ current: RebuildRequest | undefined }}
 */
export const requestedRebuild = createRawState(
  /** @type {RebuildRequest | undefined} */ (undefined),
);

/**
 * Whether a deployment has reached a state that won’t change on its own, so there’s no need to look
 * it up again. A finished one isn’t settled while another deployment of the same commit is running,
 * or while the deployment may be yet to start.
 * @param {DeployStatus} [status] Recorded deployment.
 * @returns {boolean} Result.
 */
export const isDeploySettled = (status) => {
  const { state, othersPending = false, provisionalUntil } = status ?? {};

  return (
    state === 'unknown' ||
    ((state === 'ready' || state === 'error') && !othersPending && !provisionalUntil)
  );
};

/**
 * Drop the deployments recorded for the given commits. Called when a pull request is closed, so the
 * state doesn’t grow for the lifetime of the session.
 * @param {(string | undefined)[]} shas Commit SHAs to forget. A pull request opened in an older
 * session may have no head commit recorded, so a missing one is simply ignored.
 */
export const forgetDeployments = (shas) => {
  const targets = shas.filter((sha) => !!sha);

  if (!targets.length) {
    return;
  }

  deployments.current = Object.fromEntries(
    Object.entries(deployments.current).filter(([sha]) => !targets.includes(sha)),
  );
};

/**
 * Reset every deployment state. Called when the user signs out.
 */
export const resetDeployments = () => {
  deployments.current = {};
  productionSHA.current = '';
  deployPollTimedOut.current = false;
  lastCommitPublishHint.current = { published: true, time: 0 };
  siteBuildTracked.current = false;
  requestedRebuild.current = undefined;
};

/**
 * Start or stop following the build of the production site in the toolbar.
 * @param {boolean} deploying `true` after a commit made here that should start a deployment,
 * `false` after one made with a skip-CI option.
 */
export const trackSiteBuild = (deploying) => {
  siteBuildTracked.current = deploying;

  // A new commit is worth watching even if the re-checks gave up on an earlier one. Left set, the
  // flag would keep the toolbar from asking for the re-checks, which are what clear it
  if (deploying) {
    deployPollTimedOut.current = false;
  }
};

/**
 * Stop following the build of the production site, e.g. when the user closes the toolbar control.
 * The next commit made here starts it again.
 */
export const dismissSiteBuild = () => {
  siteBuildTracked.current = false;
};

/**
 * Record what the last commit is expected to have done, worked out without asking the CI/CD
 * provider: `true` when it should have started a deployment, `false` when it shouldn’t have. It’s
 * called when the commit message carries a skip-CI marker, when a commit is made with a known
 * skip-CI option, and when the user triggers a deployment by hand.
 *
 * The time is recorded along with it so that {@link isLastCommitPublished} can tell a deployment
 * read before this point from one read after: the failed build the user has just asked to retry
 * describes an earlier state of the commit, and mustn’t go on saying the site is out of date.
 * @param {boolean} published Whether the last commit is expected to have started a deployment.
 */
export const setLastCommitPublishHint = (published) => {
  lastCommitPublishHint.current = { published, time: Date.now() };
};
