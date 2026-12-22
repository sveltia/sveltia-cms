import { changeSet, getKnownBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { pollUntil } from '$lib/services/backends/git/shared/poll';
import {
  parseRestPullRequest,
  PULL_REQUEST_DESCRIPTION,
} from '$lib/services/backends/git/shared/pull-requests';
import {
  getRepositoryPath,
  isSameRepository,
  lookUpBaseBranch,
  toRepositoryPath,
} from '$lib/services/backends/git/shared/repository';
import { resolveWorkingRepository } from '$lib/services/backends/git/shared/working-repository';
import { cmsConfig } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';
import { awaitLater, runConcurrently } from '$lib/services/utils/scheduling';
import { getChangeSetBranchName, parseBranchName } from '$lib/services/workflow/branch';
import {
  getForkBranchName,
  getUpstreamBranchName,
  parseForkBranchName,
} from '$lib/services/workflow/forks';
import { getStatusFromLabels } from '$lib/services/workflow/labels';
import {
  ENTRY_ALREADY_PUBLISHED,
  forkedRepository,
  getForkPath,
  openAuthoring,
  openAuthoringInitialized,
  requestForkPermission,
} from '$lib/services/workflow/open-authoring';

/**
 * @import {
 * CommitAuthor,
 * CommitOptions,
 * CommitResults,
 * FetchApiOptions,
 * ForkBranchRequest,
 * ForkRequestState,
 * RepositoryInfo,
 * RepositoryPath,
 * WorkflowPullRequest,
 * WorkflowStatus,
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
 * Get the status of a pull request a contributor opened from their fork, as a maintainer’s session
 * reads it. The contributor marks it ready or takes it back to the drafting stage with its draft
 * state, as they can’t label it, while a maintainer moving it between the review and ready stages
 * labels it. The draft state wins, so a label left over from before the contributor marked it ready
 * doesn’t keep it in the drafting stage, and one a maintainer added doesn’t take it out of there.
 * Only the ready label is taken: a removal is told by what the pull request holds, not by a label
 * anyone with access can put on it.
 * @param {object} args Arguments.
 * @param {boolean} args.draft Whether the pull request is a draft, or a work in progress.
 * @param {string[]} args.labels Names of the labels on the pull request.
 * @returns {WorkflowStatus} Status.
 */
const getForkRequestStatus = ({ draft, labels }) => {
  if (draft) {
    return 'draft';
  }

  return getStatusFromLabels(labels) === 'pending_publish' ? 'pending_publish' : 'pending_review';
};

/**
 * Build the pull request a contributor opened from their fork, for a maintainer to review, once the
 * backend has checked it comes from a fork and targets the configured branch. Only one from a
 * branch named like the CMS names its branches is taken: anything else is a code change the CMS has
 * no business showing. The name proves nothing about the content, which anyone can put on a branch
 * of a public fork, so the pull request is treated as untrusted throughout: it can’t be published
 * from the CMS, which the `fork` property alone is enough for, its description is ignored, and its
 * branch is known by a name qualified with the fork, which can’t be mistaken for a branch of the
 * configured repository. See `getForkBranchName` in `$lib/services/workflow/forks`.
 * @param {object} args Arguments.
 * @param {string} args.owner Owner of the fork, which can be a namespace with subgroups on GitLab.
 * @param {string} args.repo Name of the fork.
 * @param {string} args.headBranch Head branch name in the fork.
 * @param {boolean} args.editable Whether the contributor lets maintainers push to the branch.
 * @param {boolean} args.draft Whether the pull request is a draft, or a work in progress.
 * @param {string[]} args.labels Names of the labels on the pull request.
 * @param {(fields: Pick<WorkflowPullRequest, 'status' | 'branch' | 'description'>) =>
 * WorkflowPullRequest} parse Function to parse the rest of the pull request, given the fields
 * worked out here.
 * @returns {WorkflowPullRequest | undefined} Pull request, or `undefined` if its branch isn’t named
 * like a workflow branch.
 */
export const toForkPullRequest = ({ owner, repo, headBranch, editable, draft, labels }, parse) => {
  const branch = getForkBranchName({ owner, repo, branch: headBranch });

  if (!parseBranchName(getUpstreamBranchName(branch))) {
    return undefined;
  }

  const fields = { status: getForkRequestStatus({ draft, labels }), branch, description: '' };

  return { ...parse(fields), ...fields, fork: { owner, repo, editable } };
};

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
 * Ask the service to fork the configured repository, falling back to another name when the
 * contributor already has an unrelated repository at the default one. Unlike GitHub, which picks
 * another name itself, Gitea/Forgejo and GitLab refuse the request then.
 * @param {object} args Arguments.
 * @param {string} args.repoPath Repository path to be forked, e.g. `owner/repo`, for the error
 * message.
 * @param {() => Promise<any>} args.requestFork Function to request a fork at the default name.
 * @param {() => Promise<any>} args.requestRenamedFork Function to request a fork at the fallback
 * name.
 * @param {number[]} args.conflictStatuses HTTP status codes the service refuses a name that’s
 * already taken with.
 * @param {() => Promise<boolean>} args.isNameTaken Function to check whether the contributor has a
 * repository at the default name, which tells a name conflict from any other refusal, e.g. a fork
 * of the repository that already exists, or forking being turned off.
 * @returns {Promise<Record<string, any>>} Service’s response describing the new fork.
 * @throws {Error} When the fork could not be created.
 */
export const requestForkWithFallbackName = async ({
  repoPath,
  requestFork,
  requestRenamedFork,
  conflictStatuses,
  isNameTaken,
}) => {
  try {
    return await requestFork();
  } catch (/** @type {any} */ ex) {
    if (!conflictStatuses.includes(ex.cause?.status) || !(await isNameTaken())) {
      throw createForkError(repoPath, ex);
    }
  }

  try {
    return await requestRenamedFork();
  } catch (/** @type {any} */ ex) {
    throw createForkError(repoPath, ex);
  }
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
 * Make sure the signed-in user can publish an unpublished entry, which an Open Authoring
 * contributor can’t: merging their own pull request is what they lack the access for in the first
 * place.
 * @throws {Error} When the user is a contributor.
 */
export const checkPublishAllowed = () => {
  if (openAuthoring.current) {
    throw createLocalizedError(
      'Cannot publish as an Open Authoring contributor',
      'open_authoring.publish_unsupported',
    );
  }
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
 * Make sure an Open Authoring contributor can move an entry to the given stage. The stage that says
 * an entry is ready to be published is a maintainer’s, so it’s left out of the board and the status
 * menu for a contributor; this catches a request that got through anyway.
 * @param {WorkflowStatus} status New status.
 * @throws {Error} When the entry is being marked ready to publish.
 */
export const checkStatusAllowed = (status) => {
  if (status === 'pending_publish') {
    throw createLocalizedError(
      'Cannot mark an entry ready to publish as an Open Authoring contributor',
      'open_authoring.publish_unsupported',
    );
  }
};

/**
 * Find out whether the request an Open Authoring entry had, which a maintainer has merged since the
 * board was loaded, took everything the entry’s branch holds. It did if the branch still points at
 * the commit the request was merged at: the entry is published, and handing it over for review
 * again would open a request with nothing in it. The leftover branch is then deleted, the way the
 * next load would, and the entry reported as published. A branch that’s gone, which a maintainer
 * can delete with the merge, has nothing left on it either.
 *
 * The branch head is read afresh rather than taken from the entry: a commit made since in another
 * tab, or by a colleague sharing the fork, isn’t on record there, and deleting the branch would
 * lose it.
 * @param {object} args Arguments.
 * @param {string} args.branch Workflow branch name.
 * @param {string} args.mergedSHA Head commit the request was merged at.
 * @param {(branch: string) => Promise<string | undefined>} args.fetchBranchHead Function to read
 * the commit the branch points at, `undefined` if it’s gone.
 * @param {(branch: string) => Promise<void>} args.deleteBranch Function to delete the branch.
 * @throws {Error} An {@link ENTRY_ALREADY_PUBLISHED} error when the branch has nothing left on it.
 * Nothing is thrown when the contributor has committed to the branch since the merge, which makes
 * the entry a fresh draft.
 */
export const checkMergedBranch = async ({ branch, mergedSHA, fetchBranchHead, deleteBranch }) => {
  const head = await fetchBranchHead(branch);

  if (head && head !== mergedSHA) {
    return;
  }

  // Deleting a branch is best effort: `deleteBranch` logs a failure rather than raising it, and a
  // branch that outlives this is picked up on the next load. So is that of the change set being
  // worked on, which the CMS still reads
  if (head && branch !== changeSet.current?.branch) {
    await deleteBranch(branch);
  }

  throw createLocalizedError(ENTRY_ALREADY_PUBLISHED, 'open_authoring.entry_already_published');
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

/**
 * Build the unpublished entry an Editorial Workflow branch in the contributor’s fork holds, from
 * the branch head and the request opened from the branch, both normalized by the backend.
 * @param {object} args Arguments.
 * @param {string} args.branch Full branch name.
 * @param {string} [args.headSHA] Commit the branch points at.
 * @param {string} [args.message] Message of the head commit.
 * @param {string} [args.committedDate] Date of the head commit.
 * @param {CommitAuthor} [args.author] Author Git recorded with the head commit.
 * @param {ForkBranchRequest} [args.request] Request opened from the branch, if any.
 * @param {(request?: ForkBranchRequest) => string} [args.getTitle] Function to work out the title
 * from the request that counts, if any. Without a request there’s no title to show, so by default
 * the head commit’s message stands in. It’s the message the request would be opened with anyway.
 * @returns {WorkflowPullRequest} Parsed branch. A branch that turns out to hold nothing is dropped
 * later, once its file list is known.
 */
export const toForkBranchEntry = ({
  branch,
  headSHA,
  message,
  committedDate,
  author,
  request,
  getTitle = (req) => req?.title ?? message ?? '',
}) => {
  // A merged request is finished with. Either the branch is simply left over, in which case
  // comparing it with the configured branch turns up nothing and it drops off the board, or the
  // contributor has edited the entry again since the merge, which makes it a fresh draft. Carrying
  // the merged request forward would instead try to reopen it when the entry moves to review
  const current = request?.merged ? undefined : request;
  const isOpen = !!current?.open;
  // A closed request is treated the same as none at all: the contributor took the entry back to the
  // drafting stage, and moving it forward again reopens the request
  const inReview = isOpen && !current?.draft;

  return {
    number: current?.number,
    nodeId: current?.nodeId,
    title: getTitle(current),
    url: current?.url,
    branch,
    // The branch head, rather than the request’s: a save compares it with the branch to find out
    // whether anything has been committed since, and a closed request’s head is stale
    headSHA,
    status: inReview ? 'pending_review' : 'draft',
    createdDate: new Date(/** @type {string} */ (current?.createdAt ?? committedDate)),
    updatedDate: new Date(/** @type {string} */ (current?.updatedAt ?? committedDate)),
    // A request names its author, if the service gives one, while a branch on its own only carries
    // the identity Git recorded with the head commit
    author: current?.author ?? author,
    // An open request may already report the files it changes, which saves comparing the branch
    // with the configured branch to work them out. A closed request is left to the comparison: its
    // diff is no longer a reliable account of a branch that has moved on since
    files: (isOpen && current?.files) || [],
    // Only a maintainer merges, and a contributor is never one
    canMerge: false,
  };
};

/**
 * Report that the list of Editorial Workflow branches in the contributor’s fork has reached the
 * service’s cap. The list isn’t paginated, so going over the cap drops an arbitrary set of branches
 * from the board. Rare enough to leave unpaged, too confusing to leave unsaid.
 * @param {number} count Number of branches listed.
 * @param {number} cap Maximum number of branches the list returns.
 */
export const warnIfForkBranchListCapped = (count, cap) => {
  if (count === cap) {
    // eslint-disable-next-line no-console
    console.warn(
      `Only the first ${cap} Editorial Workflow branches in the fork are listed. ` +
        'Publish or discard some entries to see the rest.',
    );
  }
};

/**
 * Go through the Editorial Workflow branches in the contributor’s fork, deleting the ones left
 * over from a merged request and parsing the rest. A merged request whose recorded head is the
 * commit the branch still points at has nothing left on it. Tidying it up keeps the fork from
 * collecting a branch per published entry, and saves comparing each one with the configured branch
 * on every load just to find out it holds nothing. A branch the contributor has committed to since
 * the merge has a different head, so it survives and shows up as a fresh draft. The branch of the
 * change set being worked on is left out of the result but not deleted, as the CMS still reads it
 * and may commit to it again; it’s tidied up once the set has been left.
 * @template T
 * @param {T[]} items Branches as read by the backend.
 * @param {(item: T, index: number) => { branch: string, headSHA?: string, merged?: boolean,
 * mergedHeadSHA?: string }} describe Function to get the full name of a branch, the commit it
 * points at, whether the request opened from it has been merged, and the commit the merged request
 * was merged at.
 * @param {(item: T, index: number) => WorkflowPullRequest} parse Function to parse a branch that
 * isn’t left over.
 * @param {(branch: string) => Promise<void>} deleteBranch Function to delete a branch.
 * @returns {Promise<WorkflowPullRequest[]>} Parsed branches that weren’t left over.
 */
export const pruneForkBranches = async (items, describe, parse, deleteBranch) => {
  /** @type {string[]} */
  const leftover = [];
  /** @type {WorkflowPullRequest[]} */
  const pending = [];

  items.forEach((item, index) => {
    const { branch, headSHA, merged, mergedHeadSHA } = describe(item, index);

    if (merged && mergedHeadSHA === headSHA) {
      if (branch !== changeSet.current?.branch) {
        leftover.push(branch);
      }
    } else {
      pending.push(parse(item, index));
    }
  });

  // Deleting a branch is best effort: `deleteBranch` logs a failure rather than raising it, and a
  // branch that outlives this is picked up on the next load
  await runConcurrently(leftover, deleteBranch);

  return pending;
};

/**
 * Move an Open Authoring entry between the drafting and review stages. A contributor can’t label a
 * request on a repository they don’t have access to, so the stage is recorded in the request
 * itself: a draft is a branch with no request, or one that’s still a draft, while an entry in
 * review has a request waiting for a maintainer. The steps are the same on every service, which
 * supplies the requests that differ.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {WorkflowStatus} args.status New status.
 * @param {'number' | 'nodeId'} args.requestKey Property of the pull request that identifies the
 * request on the service, `undefined` until one is opened.
 * @param {(args: { branch: string, title: string, status: WorkflowStatus, description: string })
 * => Promise<WorkflowPullRequest>} args.createRequest Function to open the request.
 * @param {(pullRequest: WorkflowPullRequest) => Promise<ForkRequestState | undefined>}
 * args.fetchRequest Function to read the current state of the request. `undefined` means the
 * request couldn’t be found, in which case the entry carries on with what it knows.
 * @param {(args: { pullRequest: WorkflowPullRequest, status: WorkflowStatus, state?: string,
 * draft?: boolean }) => Promise<void>} args.applyStatus Function to bring the request in line with
 * the new status, given the state it’s in.
 * @param {(branch: string) => Promise<string | undefined>} args.fetchBranchHead Function to read
 * the commit a branch points at: see {@link checkMergedBranch}.
 * @param {(branch: string) => Promise<void>} args.deleteBranch Function to delete a branch.
 * @returns {Promise<WorkflowPullRequest>} Updated pull request, or a new one if the known one is no
 * longer the entry’s.
 * @throws {Error} When the entry is being marked ready to publish, which a contributor can’t do, or
 * has been published since the board was loaded: see {@link checkMergedBranch}.
 * @see https://github.com/sveltia/sveltia-cms/security/advisories/GHSA-8h97-74c4-g246
 */
export const updateForkStatusWith = async (args) => {
  const { pullRequest, status, requestKey, createRequest, fetchRequest, applyStatus } = args;
  const { fetchBranchHead, deleteBranch } = args;

  checkStatusAllowed(status);

  const { branch, title } = pullRequest;

  // Nothing has been opened yet, so moving out of the drafting stage is what creates the request.
  // Moving within the drafting stage leaves the branch as it is
  if (pullRequest[requestKey] === undefined) {
    return status === 'draft'
      ? { ...pullRequest, status, updatedDate: new Date() }
      : createRequest({ branch, title, status, description: PULL_REQUEST_DESCRIPTION });
  }

  // The request may have been closed, reopened or merged outside the CMS, so read the current state
  // rather than inferring it from the status the entry was last seen with
  const request = await fetchRequest(pullRequest);

  if (request) {
    const { merged, isEntryRequest, getMergedSHA } = request;

    // It may have been merged into the configured branch since the board was loaded. With nothing
    // committed to the branch since, the entry is published and has nothing left to review
    if (merged && isEntryRequest) {
      await checkMergedBranch({
        branch,
        mergedSHA: await getMergedSHA(),
        fetchBranchHead,
        deleteBranch,
      });
    }

    // Otherwise a merged request, or one aimed at another branch since the board was loaded, is no
    // longer the entry’s review, which is how the next load would see it too: reopening it or
    // taking it out of draft would put a request for that other branch in front of the maintainers,
    // or claim a merged one is in review. So the entry carries on without it, as a fresh draft. A
    // service allows one open request per head and base, so one aimed elsewhere doesn’t stand in
    // the way of a new one to the configured branch
    if (merged || !isEntryRequest) {
      return updateForkStatusWith({
        ...args,
        pullRequest: { ...pullRequest, number: undefined, nodeId: undefined, url: undefined },
      });
    }
  }

  await applyStatus({ pullRequest, status, state: request?.state, draft: request?.draft });

  return { ...pullRequest, status, updatedDate: new Date() };
};

/**
 * Open the request that hands an Open Authoring draft over for review. A service refuses a second
 * request from a branch that already has one open to the same branch, which is what happens when
 * the entry’s own request wasn’t found when the board was loaded — it sat beyond the page the load
 * read, or the contributor opened it on the service since — and the entry was taken for a draft.
 * That request is the entry’s, so it’s taken over and moved to the stage asked for, rather than
 * reported as a conflict the contributor can do nothing about. The steps are the same on every
 * service, which supplies the requests that differ.
 * @param {{ branch: string, title: string, status: WorkflowStatus, description: string }} args
 * Arguments to open the request with.
 * @param {object} service Service-specific functions and values.
 * @param {(args: { branch: string, title: string, status: WorkflowStatus, description: string })
 * => Promise<WorkflowPullRequest>} service.createRequest Function to open the request.
 * @param {number} service.existsStatus HTTP status the service refuses a second request with.
 * @param {(branch: string) => Promise<Record<string, any> | undefined>} service.fetchOpenRequest
 * Function to find the request open from the contributor’s branch to the configured branch.
 * @param {(item: Record<string, any>) => boolean} service.isEntryRequest Function to check whether
 * the request is the contributor’s own.
 * @param {(item: Record<string, any>) => string} service.getReference Function to get the
 * reference of the request to show the contributor, e.g. `#1`.
 * @param {string} service.inUseMessage English message of the error thrown when the request is
 * someone else’s.
 * @param {(item: Record<string, any>) => Promise<WorkflowPullRequest>} service.adoptRequest
 * Function to move the request to the stage asked for, and return it.
 * @returns {Promise<WorkflowPullRequest>} New or adopted request.
 * @throws {Error} When the request could not be created, including when the one standing in the
 * way is someone else’s.
 * @see https://github.com/sveltia/sveltia-cms/security/advisories/GHSA-p8qh-54q9-2qjx
 */
export const createForkRequestWith = async (args, service) => {
  const { createRequest, existsStatus, fetchOpenRequest, isEntryRequest, getReference } = service;

  try {
    return await createRequest(args);
  } catch (/** @type {any} */ ex) {
    if (ex.cause?.status !== existsStatus) {
      throw ex;
    }

    // The branch had no request the CMS found, so one open here either wasn’t found on the load, or
    // isn’t the contributor’s own
    const item = await fetchOpenRequest(args.branch).catch(() => undefined);

    // Nothing the CMS can make sense of stands in the way, or the lookup failed, so let the
    // service’s own refusal stand rather than claiming the entry is in review
    if (!item) {
      throw ex;
    }

    // Someone else opened it from the contributor’s branch, which anyone the fork lets push can do.
    // Taking it over would put their title on the entry and hand their request to the maintainers
    // in the contributor’s name, so the contributor is told what’s in the way instead
    if (!isEntryRequest(item)) {
      throw createLocalizedError(service.inUseMessage, 'workflow.branch_in_use', {
        number: getReference(item),
      });
    }

    return service.adoptRequest(item);
  }
};

/**
 * Take over a contributor’s pull request found open from the branch, as returned by the GitHub or
 * Gitea/Forgejo REST API, and move it to the stage asked for, for {@link createForkRequestWith}.
 * The entry’s title is kept rather than the one the pull request was opened with, which may have
 * been edited on the service.
 * @param {Record<string, any>} item Pull request returned by the REST API.
 * @param {{ branch: string, title: string, status: WorkflowStatus, description: string }} args
 * Arguments the request was to be opened with.
 * @param {object} service Service-specific functions and values.
 * @param {(user: Record<string, any> | undefined) => CommitAuthor | undefined} service.parseAuthor
 * Function to parse the user who opened the pull request.
 * @param {(args: { pullRequest: WorkflowPullRequest, status: WorkflowStatus, state?: string,
 * draft?: boolean }) => Promise<void>} service.applyStatus Function to bring the pull request in
 * line with the status, given the state it’s in.
 * @param {Partial<WorkflowPullRequest>} [service.overrides] Properties the service reads off the
 * pull request differently, e.g. GitHub’s GraphQL node ID.
 * @returns {Promise<WorkflowPullRequest>} Pull request.
 */
export const adoptForkPullRequest = async (
  item,
  { branch, title, status, description },
  { parseAuthor, applyStatus, overrides = {} },
) => {
  const pullRequest = parseRestPullRequest(item, {
    ...overrides,
    title,
    branch,
    status,
    author: parseAuthor(item.user),
    description,
  });

  await applyStatus({ pullRequest, status, state: item.state, draft: item.draft });

  return pullRequest;
};

/**
 * Build the pull request object standing in for an Open Authoring draft, which is nothing but a
 * branch in the contributor’s fork. The pull request is opened when they hand the entry over for
 * review, so maintainers aren’t notified about work that isn’t ready for them, and until then the
 * entry is described by the commit that created the branch.
 * @param {object} args Arguments.
 * @param {CommitResults} args.commit Commit just made on the branch.
 * @param {string} args.branch Branch name.
 * @param {string} args.title Title the pull request will be opened with.
 * @returns {WorkflowPullRequest} Pull request.
 */
export const createDraftPullRequest = ({ commit, branch, title }) => ({
  title,
  branch,
  status: /** @type {WorkflowStatus} */ ('draft'),
  createdDate: /** @type {Date} */ (commit.date),
  updatedDate: /** @type {Date} */ (commit.date),
  files: [],
  // Only a maintainer merges, and a contributor is never one
  canMerge: false,
});
