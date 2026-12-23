import { changeSet, getKnownBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { pollUntil } from '$lib/services/backends/git/shared/poll';
import {
  getRepositoryPath,
  isSameRepository,
  lookUpBaseBranch,
  toRepositoryPath,
} from '$lib/services/backends/git/shared/repository';
import { resolveWorkingRepository } from '$lib/services/backends/git/shared/working-repository';
import { cmsConfig } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';
import { awaitLater } from '$lib/services/utils/scheduling';
import { getChangeSetBranchName } from '$lib/services/workflow/branch';
import { parseForkBranchName } from '$lib/services/workflow/forks';
import {
  forkedRepository,
  getForkPath,
  openAuthoring,
  openAuthoringInitialized,
  requestForkPermission,
} from '$lib/services/workflow/open-authoring';

/**
 * @import {
 * CommitOptions,
 * FetchApiOptions,
 * RepositoryInfo,
 * RepositoryPath,
 * } from '$lib/types/private';
 * @import { GitBackend } from '$lib/types/public';
 */

/**
 * How long to wait for a newly requested fork to become available. A service copies the repository
 * in the background, and a large one can take a while, so the polling is generous before giving up.
 */
const FORK_POLL = {
  interval: 1000,
  attempts: 30,
};

/**
 * Check whether Open Authoring is turned on for the given backend in the site configuration. It
 * doesn’t mean the signed-in user is actually contributing through a fork: a user who can write to
 * the configured repository keeps working on it directly. Use the `openAuthoring` store for that.
 * @param {GitBackend['name'] | GitBackend['name'][]} name Backend name, e.g. `github`, or the names
 * of a backend that has more than one, e.g. `gitea` and `forgejo`.
 * @returns {boolean} `true` if the given backend is configured, with the `open_authoring` option
 * enabled. It’s off with Sveltia CMS Additions, whose token belongs to the site’s app or bot
 * account, and which decides who can write.
 */
export const isOpenAuthoringConfiguredFor = (name) => {
  const { backend } = cmsConfig.current ?? {};
  const names = Array.isArray(name) ? name : [name];

  return (
    !!backend &&
    /** @type {string[]} */ (names).includes(backend.name) &&
    'open_authoring' in backend &&
    backend.open_authoring === true &&
    /** @type {any} */ (backend).auth_type !== 'additions'
  );
};

/**
 * Get the repository that receives the CMS’s commits: the signed-in user’s fork when the current
 * session is an Open Authoring one, and the configured repository otherwise. Content is always read
 * from the configured repository, so this is only for writes and for the branches behind them.
 * @param {RepositoryInfo} repository Configured repository.
 * @returns {RepositoryPath} Repository owner and name.
 */
export const resolveWorkflowRepository = ({ owner, repo }) =>
  forkedRepository.current ?? { owner, repo };

/**
 * Get the repository a workflow branch lives in, and its name there. That’s the repository given
 * by {@link resolveWorkflowRepository}, except for the branch of a pull request a contributor
 * opened from their fork, which a maintainer reviewing it pushes to in that fork. See
 * `getForkBranchName` in `$lib/services/workflow/forks`.
 * @param {RepositoryInfo} repository Configured repository.
 * @param {string} branch Branch name as the CMS knows it.
 * @returns {RepositoryPath & { branch: string }} Repository owner and name, and the branch name.
 */
export const resolveBranchRepository = (repository, branch) =>
  parseForkBranchName(branch) ?? { ...resolveWorkflowRepository(repository), branch };

/**
 * Get the repository holding the given workflow branch, and the branch’s name there, or those of
 * the branch being worked on when there’s no workflow branch.
 * @param {RepositoryInfo} repository Configured repository.
 * @param {string | undefined} workflowBranch Workflow branch name as the CMS knows it, if any.
 * @returns {RepositoryPath & { branch?: string }} Repository owner and name, and the branch name.
 */
export const resolveSourceRepository = (repository, workflowBranch) =>
  workflowBranch
    ? resolveBranchRepository(repository, workflowBranch)
    : resolveWorkingRepository(repository);

/**
 * Make sure a fork can be created, which takes both the service allowing it and the user agreeing
 * to it. Creating a repository on someone’s account is not something to do behind their back.
 * @param {object} args Arguments.
 * @param {string} args.repoPath Repository path to be forked, e.g. `owner/repo`.
 * @param {boolean} args.allowForking Whether the service allows the repository to be forked.
 * @throws {Error} When forking is turned off, or the user declined it.
 */
export const ensureForkPermission = async ({ repoPath, allowForking }) => {
  // Say so rather than letting the fork request fail with nothing to act on
  if (!allowForking) {
    throw createLocalizedError(
      'The repository does not allow forking',
      'open_authoring.forking_disabled',
      { repo: repoPath },
    );
  }

  if (!(await requestForkPermission(repoPath))) {
    throw createLocalizedError(
      'Permission to fork the repository was declined',
      'open_authoring.fork_declined',
    );
  }
};

/**
 * Log the given failure to create a fork and create an error that tells the user about it.
 * @param {string} repoPath Repository path that was to be forked, e.g. `owner/repo`.
 * @param {Error} ex Failure.
 * @returns {Error} Error to throw.
 */
export const createForkError = (repoPath, ex) => {
  // eslint-disable-next-line no-console
  console.error('Failed to fork the repository.', ex);

  return createLocalizedError('Failed to fork the repository.', 'open_authoring.fork_failed', {
    repo: repoPath,
  });
};

/**
 * Wait until a newly requested fork can be committed to. A service creates a fork asynchronously
 * and the request returns before the copy is complete, so committing to it right away could fail.
 * @param {object} args Arguments.
 * @param {string} args.repoPath Fork path, e.g. `owner/repo`, for the error message.
 * @param {() => Promise<'ready' | 'pending' | 'failed'>} args.checkFork Function to report how far
 * the copy has got. `failed` is for a service that says it has given up, which no amount of waiting
 * will change.
 * @param {number} [args.attemptsLeft] Number of checks at most, including the first one.
 * @throws {Error} When the fork hasn’t become available within the allotted time, or the copy
 * failed outright.
 */
export const pollForFork = async ({ repoPath, checkFork, attemptsLeft = FORK_POLL.attempts }) => {
  const status = await pollUntil(checkFork, (value) => value !== 'pending', {
    ...FORK_POLL,
    attempts: attemptsLeft,
  });

  if (status === 'ready') {
    return;
  }

  // Retrying wouldn’t help: the service has given up on the copy, and the contributor has a broken
  // repository on their account that they have to remove before trying again
  if (status === 'failed') {
    throw createLocalizedError('The fork could not be created.', 'open_authoring.fork_failed', {
      repo: repoPath,
    });
  }

  throw createLocalizedError(
    'Timed out waiting for the fork to be created.',
    'open_authoring.fork_failed',
    { repo: repoPath },
  );
};

/**
 * Run a backend’s Open Authoring set-up for the signed-in user. Whether they end up on a fork or,
 * as a maintainer, on the configured repository, the outcome is flagged as known once the set-up
 * has completed, for what depends on it.
 * @param {() => Promise<void>} setUp Backend’s set-up, which records a fork if the user needs one.
 * @throws {Error} When the fork could not be set up.
 * @see https://sveltiacms.app/docs/workflows/open
 */
export const runOpenAuthoringSetUp = async (setUp) => {
  forkedRepository.current = undefined;
  openAuthoringInitialized.current = false;

  await setUp();

  openAuthoringInitialized.current = true;
};

/**
 * Work out how the signed-in user is going to write to the repository, and set up a fork for them
 * if they can’t write to the configured one. This replaces the plain access check performed when
 * Open Authoring is turned off, because a contributor without write access is expected here rather
 * than turned away. The steps are the same on every service, which supplies the requests that
 * differ.
 * @template {{ canWrite: boolean }} A
 * @param {object} args Arguments.
 * @param {RepositoryPath & { branch?: string }} args.repository Configured repository.
 * @param {() => Promise<A>} args.fetchAccess Function to read the signed-in user’s access to the
 * configured repository.
 * @param {() => Promise<unknown>} [args.fetchDefaultBranchName] Function to resolve the branch name
 * once the user turns out to be a contributor, before an existing fork is prepared, if that needs
 * it. It’s otherwise resolved later in the data load.
 * @param {() => Promise<RepositoryPath | undefined>} args.fetchFork Function to look up the user’s
 * existing fork. It runs alongside `fetchDefaultBranchName`, so it mustn’t rely on the branch name.
 * @param {(fork: RepositoryPath) => Promise<void>} [args.prepareFork] Function to bring an existing
 * fork up to date, or check it’s usable, before it’s taken.
 * @param {(access: A) => boolean | Promise<boolean>} args.fetchForkingAllowed Function to tell
 * whether the configured repository can be forked, given the access read earlier.
 * @param {() => Promise<RepositoryPath>} args.createFork Function to create a fork.
 * @throws {Error} When the fork could not be set up.
 * @see https://sveltiacms.app/docs/workflows/open
 */
export const setUpForkFor = async (args) => {
  const { repository, fetchAccess, fetchFork, prepareFork, fetchForkingAllowed } = args;
  const { fetchDefaultBranchName } = args;
  const access = await fetchAccess();

  // A maintainer keeps working on the configured repository, as if Open Authoring was off
  if (access.canWrite) {
    return;
  }

  // The fork is looked up by the repository’s owner and name, not its branch, so it’s looked up
  // while the branch name is resolved. A failure to resolve the branch is still reported first
  const forkPromise = awaitLater(fetchFork());

  // With a change set open, the branch being worked on is the set’s, so it’s the base branch that
  // the fork is prepared with
  if (fetchDefaultBranchName && !getKnownBaseBranch(repository)) {
    await lookUpBaseBranch(repository, fetchDefaultBranchName);
  }

  const existingFork = await forkPromise;

  if (existingFork) {
    await prepareFork?.(existingFork);
    forkedRepository.current = existingFork;

    return;
  }

  // Forking can be turned off on the repository or the instance, and the user has to agree to it
  await ensureForkPermission({
    repoPath: `${repository.owner}/${repository.repo}`,
    allowForking: await fetchForkingAllowed(access),
  });

  forkedRepository.current = await args.createFork();
};

/**
 * Check whether a commit to the given branch lands on a change set in the contributor’s fork. The
 * set’s branch is only named with the fork’s path once the fork has been set up, which is when the
 * set is worked on there.
 * @param {string | undefined} branch Branch being committed to.
 * @returns {boolean} Result.
 */
const isForkChangeSetBranch = (branch) => {
  const { id, branch: setBranch } = changeSet.current ?? {};

  return !!id && branch === setBranch && setBranch === getChangeSetBranchName(id);
};

/**
 * Make sure the signed-in user can make the given commit. An Open Authoring contributor can’t write
 * to the configured repository at all, so a change that doesn’t go through Editorial Workflow has
 * nowhere to land, unless a change set is open, whose branch in their fork takes it. This fails
 * with an explanation rather than letting the API reject the commit with a bare permission error.
 * @param {CommitOptions} options Commit options.
 * @param {RepositoryInfo} [repository] Configured repository, whose `branch` is committed to when
 * the options name no workflow branch.
 * @throws {Error} When the user is a contributor and the commit isn’t on a workflow branch or the
 * branch of a change set.
 */
export const checkDirectCommitAllowed = ({ branch }, repository) => {
  if (openAuthoring.current && !branch && !isForkChangeSetBranch(repository?.branch)) {
    throw createLocalizedError(
      'Cannot commit directly to the configured repository',
      'open_authoring.direct_commit_unsupported',
    );
  }
};

/**
 * Report that a request to bring the contributor’s fork up to date with the upstream repository
 * failed. The fork still works when it trails the upstream, it just makes for a noisier pull
 * request, so this only warns.
 * @param {RepositoryPath} fork Fork.
 * @param {any} error Error the request failed with.
 */
export const warnForkSyncError = (fork, error) => {
  // eslint-disable-next-line no-console
  console.warn(`Failed to sync the ${getForkPath(fork)} fork with the upstream repository.`, error);
};

/**
 * Report that the contributor’s fork can’t be fast-forwarded to the upstream repository, e.g.
 * because it has commits of its own on the branch, which the CMS can’t resolve on their behalf.
 * Like {@link warnForkSyncError}, this only warns.
 * @param {RepositoryPath} fork Fork.
 */
export const warnForkNotFastForwarded = (fork) => {
  // eslint-disable-next-line no-console
  console.warn(
    `The ${getForkPath(fork)} fork could not be fast-forwarded to the upstream repository.`,
  );
};

/**
 * Bring the fork’s copy of the given branch up to date with the configured repository, so a new
 * workflow branch starts from what’s currently on the site and the resulting pull request only
 * contains the entry being edited. GitHub and Gitea take the same `merge-upstream` request, which
 * is sent unless another one is given. A failure is logged rather than raised: a fork that has
 * drifted still works, it just makes for a noisier pull request.
 * @param {RepositoryPath} fork Fork to update.
 * @param {string | undefined} branch Branch name.
 * @param {() => Promise<Response | undefined>} [request] Function to send another request instead,
 * resolving to `undefined` when it found nothing to send.
 * @see https://docs.github.com/en/rest/branches/branches#sync-a-fork-branch-with-the-upstream-repository
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoMergeUpstream
 */
export const syncForkWith = async (fork, branch, request) => {
  /** @type {Response | undefined} */
  let response;

  try {
    response = /** @type {Response | undefined} */ (
      await (request
        ? request()
        : fetchAPI(`${getRepositoryPath(fork)}/merge-upstream`, {
            method: 'POST',
            body: { branch },
            responseType: 'raw',
          }))
    );
  } catch (/** @type {any} */ ex) {
    warnForkSyncError(fork, ex);

    return;
  }

  // The request is refused when the fork has commits of its own on the branch that can’t be
  // fast-forwarded or merged, which is a state the CMS can’t resolve on the contributor’s behalf.
  // On GitHub, it’s also refused when the update would change GitHub Actions workflow files and
  // the OAuth token lacks the `workflow` scope
  if (response && !response.ok) {
    warnForkNotFastForwarded(fork);
  }
};

/**
 * Look for the fork at the name GitHub or Gitea/Forgejo gives it by default, which is the parent’s.
 * This is where it is unless the contributor renamed it, or already had a repository of that name
 * when the fork was made. A repository that happens to share the name but isn’t a fork of the
 * configured one is ignored.
 * @param {RepositoryPath} repository Configured repository.
 * @param {FetchApiOptions} [options] Request options.
 * @returns {Promise<RepositoryPath | undefined>} The fork, or `undefined` if it isn’t there.
 * @see https://docs.github.com/en/rest/repos/repos#get-a-repository
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGet
 */
export const fetchForkByNameFor = async (repository, options) => {
  const userName = /** @type {string} */ (user.account?.login);

  // Only a missing repository means there’s no fork at the name. Reading a rate limit or an outage
  // the same way would have the contributor asked to create another one, so that is passed on
  const result = /** @type {Record<string, any> | undefined} */ (
    await fetchAPIOrUndefined(
      getRepositoryPath({ owner: userName, repo: repository.repo }),
      options,
    )
  );

  // The service redirects a request for a repository that was renamed or transferred, so the one
  // it answered with can sit on an account other than the one asked for. Everything the CMS writes
  // goes to this repository, so take it only once it’s confirmed to be the signed-in user’s own
  return result?.fork &&
    isSameRepository(result.parent?.full_name, repository) &&
    result.owner?.login?.toLowerCase() === userName.toLowerCase()
    ? toRepositoryPath(result.full_name)
    : undefined;
};
