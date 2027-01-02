import { sleep } from '@sveltia/utils/misc';

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import {
  createLastCommitError,
  createLocalizedError,
} from '$lib/services/backends/git/shared/errors';
import { createDraftPullRequest } from '$lib/services/backends/git/shared/fork-requests';
import {
  getPullRequestDescription,
  setDeletionGroup,
} from '$lib/services/backends/git/shared/pull-request-helpers';
import { getDeletionGroup } from '$lib/services/backends/git/shared/pull-requests';
import { getPullRequestPath } from '$lib/services/backends/git/shared/repository';
import { cmsConfig } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';
import { parseForkBranchName } from '$lib/services/workflow/forks';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

/**
 * @import {
 * CommitOptions,
 * CommitResults,
 * FileChange,
 * RepositoryInfo,
 * RepositoryPath,
 * WorkflowChangedFile,
 * WorkflowMergeState,
 * WorkflowPullRequest,
 * WorkflowSaveOptions,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Most pages of a list to get. GitHub lists up to 3,000 files of a pull request, which is 30 pages.
 */
const MAX_LIST_PAGES = 30;

/**
 * Get every page of a list the REST API returns in pages, e.g. the files of a pull request with
 * more of them than fit in one.
 * @param {string} path Request path of the first page, which has a query string.
 * @param {number} pageSize Number of items in a full page.
 * @param {number} [page] Page to start with.
 * @returns {Promise<Record<string, any>[]>} Items.
 */
export const fetchAllListPages = async (path, pageSize, page = 1) => {
  const items = /** @type {Record<string, any>[]} */ (
    await fetchAPI(page === 1 ? path : `${path}&page=${page}`)
  );

  return items.length >= pageSize && page < MAX_LIST_PAGES
    ? [...items, ...(await fetchAllListPages(path, pageSize, page + 1))]
    : items;
};

/**
 * Create the function that opens the pull request of a change set, whose branch already holds a
 * commit. It starts as a draft.
 * @param {(args: { branch: string, title: string, status: WorkflowStatus, description: string })
 * => Promise<WorkflowPullRequest>} createPullRequest Function of the service opening a request.
 * @returns {(args: { branch: string, title: string }) => Promise<WorkflowPullRequest>} Function.
 */
export const createRequestOpener =
  (createPullRequest) =>
  ({ branch, title }) =>
    createPullRequest({
      branch,
      title,
      status: 'draft',
      description: getPullRequestDescription(),
    });

/**
 * Function to open a pull request with the given description on the service.
 * @typedef {(args: { branch: string, title: string, status: WorkflowStatus, description: string })
 * => Promise<WorkflowPullRequest>} CreatePullRequest
 */

/**
 * Function to update the description of an existing pull request on the service. The current
 * description is read first and passed to `transform`, which returns the new one, so the rest of a
 * description a maintainer may have edited is kept as it is.
 * @typedef {(pullRequest: WorkflowPullRequest, transform: (description: string) => string) =>
 * Promise<string>} UpdateDescription
 */

/**
 * Whether the `squash_merges` backend option is enabled, so a pull request of Editorial Workflow is
 * squash-merged when the entry is published.
 * @returns {boolean} Result.
 */
export const isSquashMergeEnabled = () => {
  const { backend } = cmsConfig.current ?? {};

  return backend && 'squash_merges' in backend ? !!backend.squash_merges : false;
};

/**
 * Delete a branch with the given REST API request. A branch that’s already gone, for example when
 * its pull request was merged, is fine, and any other failure is only reported in the console.
 * @param {object} args Arguments.
 * @param {string} args.branch Branch name.
 * @param {string} args.path REST API path to send the `DELETE` request to.
 * @param {number[]} args.goneStatuses HTTP status codes meaning the branch is already gone.
 * @throws {Error} When the branch is in a contributor’s fork, which is theirs to delete: a
 * maintainer only closes the pull request from it.
 */
export const deleteRemoteBranch = async ({ branch, path, goneStatuses }) => {
  if (parseForkBranchName(branch)) {
    throw new Error('A branch in a contributor’s fork cannot be deleted.');
  }

  try {
    await fetchAPI(path, { method: 'DELETE', responseType: 'text' });
  } catch (/** @type {any} */ ex) {
    // The branch is already gone, which is what was wanted
    if (goneStatuses.includes(ex.cause?.status)) {
      return;
    }

    // Leaving the branch behind is harmless, but it makes the next pull request for the same entry
    // start from an existing branch, so make the failure visible rather than swallowing it
    // eslint-disable-next-line no-console
    console.warn(`Failed to delete the ${branch} branch.`, ex);
  }
};

/**
 * Open the pull request for a workflow branch the first save has just created. With Open Authoring
 * a draft is a branch without a pull request, so none is opened for it yet; a removal has no review
 * stages to move through, though, so its pull request is opened right away like it is in the
 * regular flow.
 * @param {object} args Arguments.
 * @param {CommitResults} args.commit Results of the commit that created the branch.
 * @param {string} args.branch Workflow branch name.
 * @param {string} args.title Pull request title.
 * @param {WorkflowStatus} args.status Status to open the pull request with.
 * @param {string} [args.deletionGroup] Deletion group to record in the pull request description.
 * See {@link getDeletionGroup}.
 * @param {CreatePullRequest} args.createPullRequest Function to open a pull request on the service.
 * @returns {Promise<WorkflowPullRequest>} New pull request.
 */
export const openWorkflowPullRequest = async ({
  commit,
  branch,
  title,
  status,
  deletionGroup,
  createPullRequest,
}) => {
  if (openAuthoring.current && status === 'draft') {
    return createDraftPullRequest({ commit, branch, title });
  }

  return createPullRequest({
    branch,
    title,
    status,
    description: getPullRequestDescription(deletionGroup),
  });
};

/**
 * Commit the given changes on the workflow branch, creating the branch and the pull request if they
 * don’t exist yet. This is the flow of a service whose commit itself creates the workflow branch on
 * the first save, so it doesn’t need a request of its own.
 * @param {WorkflowSaveOptions} args Arguments.
 * @param {object} service Service-specific functions.
 * @param {(changes: FileChange[], options: CommitOptions) => Promise<CommitResults>}
 * service.commitToNewBranch Function to commit on a workflow branch no pull request is known for.
 * @param {(changes: FileChange[], options: CommitOptions, pullRequest: WorkflowPullRequest) =>
 * Promise<CommitResults>} service.commitToExistingBranch Function to commit onto the branch of an
 * existing pull request.
 * @param {CreatePullRequest} service.createPullRequest Function to open a pull request on the
 * service.
 * @param {UpdateDescription} service.updateDescription Function to update the description of an
 * existing pull request, which records the deletion group.
 * @returns {Promise<{ commit: CommitResults, pullRequest: WorkflowPullRequest }>} Commit results
 * and the new or updated pull request.
 * @throws {Error} When the pull request comes from a fork whose contributor doesn’t let maintainers
 * push to it.
 */
export const saveWorkflowBranch = async (
  { changes, options, branch, title, status, pullRequest, deletionGroup },
  { commitToNewBranch, commitToExistingBranch, createPullRequest, updateDescription },
) => {
  // The Git service would refuse the commit anyway, but with a message about permissions that says
  // nothing of the contributor’s choice behind it
  if (pullRequest?.fork && !pullRequest.fork.editable) {
    throw createLocalizedError('Failed to save the changes.', 'workflow.fork_not_editable');
  }

  if (pullRequest) {
    // A reused pull request may be deleted along with other entries, or carry the record of an
    // earlier deletion it no longer belongs to. The record is brought in line before the commit, so
    // a failure leaves the pull request as it was rather than committed with a wrong record
    const recorded =
      getDeletionGroup(pullRequest) === deletionGroup
        ? pullRequest
        : {
            ...pullRequest,
            description: await updateDescription(pullRequest, (description) =>
              setDeletionGroup(description, deletionGroup),
            ),
          };

    return {
      commit: await commitToExistingBranch(changes, { ...options, branch }, pullRequest),
      pullRequest: recorded,
    };
  }

  const commit = await commitToNewBranch(changes, { ...options, branch });

  return {
    commit,
    pullRequest: await openWorkflowPullRequest({
      commit,
      branch,
      title,
      status,
      deletionGroup,
      createPullRequest,
    }),
  };
};

/**
 * Deal with a workflow branch that already exists although no pull request is known for it, when
 * the CMS is about to start one. The branch is left over from an earlier pull request for the same
 * entry, which the CMS knows nothing about — one merged without deleting the branch, or one that
 * was closed on the service rather than discarded here, which leaves the branch behind. Starting
 * the new pull request from the branch as it stands would carry that earlier work into it — a
 * merged one adds nothing, but a closed one brings back what was thrown away — so the branch starts
 * over from the configured branch. With Open Authoring a draft is a branch without a pull request,
 * so there’s no telling a leftover from a live one; the branch is kept, and it shows up as a draft
 * the next time the fork is listed. The fork is the contributor’s own, so nobody else’s work can be
 * on it.
 * @template T
 * @param {object} args Arguments.
 * @param {() => Promise<string | undefined>} args.findOpenPullRequest Function to look up a pull
 * request open from the branch, returning its reference, e.g. `#1`, or `undefined` if there’s none.
 * @param {string} args.inUseMessage English message of the error thrown when one is open.
 * @param {() => Promise<T> | T} args.keepBranch Function to go on with the branch as it is.
 * @param {() => Promise<T>} args.startOver Function to make the branch start over from the
 * configured branch, e.g. by deleting it and creating it afresh.
 * @returns {Promise<T>} Result of `keepBranch` or `startOver`.
 * @throws {Error} When a pull request is open from the branch.
 */
export const handleExistingWorkflowBranch = async ({
  findOpenPullRequest,
  inUseMessage,
  keepBranch,
  startOver,
}) => {
  if (openAuthoring.current) {
    return keepBranch();
  }

  // A pull request open from the branch is one the board doesn’t show: it has lost its status
  // label, it sits beyond the number of pull requests fetched, it goes to another branch, or it was
  // never the CMS’s. Committing onto it would take whatever else it holds along with the entry,
  // unseen, and starting the branch over would close it or drop its commits, so the save is refused
  // instead, and the branch is left alone
  const number = await findOpenPullRequest();

  if (number) {
    throw createLocalizedError(inUseMessage, 'workflow.branch_in_use', { number });
  }

  return startOver();
};

/**
 * Commit the given changes on a workflow branch that no pull request is known for. The branch is
 * usually created along with the commit, but it can already exist, in which case it’s dealt with by
 * {@link handleExistingWorkflowBranch}: deleted and created afresh, or kept with Open Authoring.
 * @param {object} args Arguments.
 * @param {string} args.branch Workflow branch name.
 * @param {number} args.branchExistsStatus HTTP status code the service refuses a commit creating
 * the branch with once the branch exists.
 * @param {() => Promise<CommitResults>} args.commitFromStart Function to commit the changes on a
 * branch created from the configured one.
 * @param {() => Promise<CommitResults>} args.commitOnBranch Function to commit the changes onto the
 * existing branch.
 * @param {() => Promise<string | undefined>} args.findOpenPullRequest Function to look up a pull
 * request open from the branch, returning its reference, e.g. `#1`, or `undefined` if there’s none.
 * @param {string} args.inUseMessage English message of the error thrown when one is open.
 * @param {(branch: string) => Promise<void>} args.deleteBranch Function to delete the branch.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {Error} When the branch exists and a pull request is open from it.
 */
export const commitToNewWorkflowBranch = async ({
  branch,
  branchExistsStatus,
  commitFromStart,
  commitOnBranch,
  findOpenPullRequest,
  inUseMessage,
  deleteBranch,
}) => {
  try {
    return await commitFromStart();
  } catch (/** @type {any} */ ex) {
    // The service rejects creating the branch outright once it exists. Anything else is a real
    // failure
    if (ex.cause?.status !== branchExistsStatus) {
      throw ex;
    }
  }

  return handleExistingWorkflowBranch({
    findOpenPullRequest,
    inUseMessage,
    keepBranch: commitOnBranch,
    /**
     * Delete the branch, and commit the changes on one created afresh.
     * @returns {Promise<CommitResults>} Commit results.
     */
    startOver: async () => {
      await deleteBranch(branch);

      return commitFromStart();
    },
  });
};

/**
 * Create the error for a save onto a workflow branch that is gone, e.g. with a pull request merged
 * or closed on the service, which is worth saying in words rather than with the service’s message
 * about a branch it can’t find.
 * @param {string} branch Workflow branch name.
 * @param {RepositoryPath} repository Repository the branch lived in.
 * @returns {Error} Error.
 */
export const createBranchGoneError = (branch, repository) =>
  createLocalizedError('Failed to save the changes.', 'branch_not_found', {
    repo: repository.repo,
    branch,
  });

/**
 * Make sure the workflow branch of an existing pull request still points at the commit the entry
 * was loaded or saved at, which the conflict check has just compared it with, before committing
 * onto it. Without a head on record there’s nothing to compare, which is refused just the same.
 * @param {object} args Arguments.
 * @param {string} args.branch Workflow branch name.
 * @param {string | undefined} args.headSHA Head commit on record.
 * @param {(branch: string) => Promise<string | undefined>} args.fetchBranchHead Function to fetch
 * the commit the branch points at, or `undefined` if the branch is gone.
 * @param {(branch: string) => RepositoryPath & { branch: string }} args.getBranchRepository
 * Function to get the repository the branch lives in, and its name there, which for a contributor’s
 * branch is the fork and not the name the CMS knows it by.
 * @returns {Promise<string>} Head commit on record.
 * @throws {Error} When the branch is gone, or points at another commit than the one on record.
 */
export const assertBranchAtHead = async ({
  branch,
  headSHA,
  fetchBranchHead,
  getBranchRepository,
}) => {
  const head = await fetchBranchHead(branch);

  if (head === undefined) {
    const { branch: name, ...repository } = getBranchRepository(branch);

    throw createBranchGoneError(name, repository);
  }

  // Trying again reloads the entry first, which takes the other commit into account
  if (!headSHA || head !== headSHA) {
    throw createLocalizedError(
      'The workflow branch has moved since the entry was loaded.',
      'save_conflict.branch_moved',
    );
  }

  return headSHA;
};

/**
 * Update the status of a pull request whose status is kept in a label, as on GitHub and
 * Gitea/Forgejo, along with its draft state, so a pull request in the `draft` status can’t be
 * merged accidentally. With Open Authoring the fork flow takes over, as a contributor can’t label a
 * pull request on the upstream repository.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {WorkflowStatus} status New status.
 * @param {object} service Service-specific functions.
 * @param {(pullRequest: WorkflowPullRequest, status: WorkflowStatus) =>
 * Promise<WorkflowPullRequest>} service.updateForkStatus Function to update the status of a pull
 * request with Open Authoring.
 * @param {(pullRequest: WorkflowPullRequest, status: WorkflowStatus) => Promise<void>}
 * service.updateLabels Function to replace the status label of the pull request.
 * @param {(pullRequest: WorkflowPullRequest, isDraft: boolean) => Promise<void>}
 * service.updateDraftState Function to mark the pull request as a draft or ready for review.
 * @returns {Promise<WorkflowPullRequest>} Updated pull request.
 */
export const updateLabelledStatus = async (
  pullRequest,
  status,
  { updateForkStatus, updateLabels, updateDraftState },
) => {
  if (openAuthoring.current) {
    return updateForkStatus(pullRequest, status);
  }

  const isDraft = status === 'draft';

  await updateLabels(pullRequest, status);

  // Only the transitions into and out of the `draft` status change the draft state, so moving
  // between the review and ready stages needs no further request
  if (isDraft !== (pullRequest.status === 'draft')) {
    await updateDraftState(pullRequest, isDraft);
  }

  return { ...pullRequest, status, updatedDate: new Date() };
};

/**
 * Get the folders holding the given files, each listed once. A file at the repository root is held
 * by the root, given as an empty string.
 * @param {string[]} paths File paths.
 * @returns {string[]} Folder paths.
 */
export const getParentDirs = (paths) => [
  ...new Set(paths.map((path) => path.slice(0, Math.max(path.lastIndexOf('/'), 0)))),
];

/**
 * Fetch the commit the base branch of the configured repository points at, for the checks made
 * before a pull request is merged. A bare branch name could stand for a tag as well, which Git
 * takes over a branch of the same name, so anyone who can push a tag could have the pull request
 * compared with a commit of their choice. The checks therefore ask for the commit of this SHA.
 * @param {object} args Arguments.
 * @param {RepositoryInfo} args.repository Configured repository.
 * @param {(branch: string) => Promise<string | undefined>} args.fetchBranchHead Function to read
 * the head of a branch of that repository, with an endpoint that only looks up branches.
 * @returns {Promise<string>} Commit SHA.
 * @throws {Error} When the branch doesn’t exist, or can’t be read.
 */
export const fetchBaseBranchHead = async ({ repository, fetchBranchHead }) => {
  const branch = /** @type {string} */ (getBaseBranch(repository));
  const sha = await fetchBranchHead(branch);

  if (!sha) {
    throw createLastCommitError('branch_not_found', { repo: repository.repo, branch });
  }

  return sha;
};

/**
 * Sort the given files by how they are on two sides, such as a branch and a commit.
 * @param {string[]} paths File paths.
 * @param {Map<string, string>} base Map of file path to a value that tells what is there on one
 * side, e.g. its mode and object ID. A file that isn’t found has none.
 * @param {Map<string, string>} head Same for the other side.
 * @returns {{ identical: string[], missing: string[] }} Paths of the files found on both sides with
 * the same value, and of those found on neither. Any other path is left out.
 */
export const comparePathStates = (paths, base, head) => ({
  identical: paths.filter((path) => base.has(path) && base.get(path) === head.get(path)),
  missing: paths.filter((path) => !base.has(path) && !head.has(path)),
});

/**
 * Convert the changed files a pull request’s REST API reports to {@link WorkflowChangedFile} ones,
 * along with their Git file modes, which the list leaves out. A removed file has no mode to read.
 * @param {Record<string, any>[]} files Files returned by the REST API.
 * @param {object} args Arguments.
 * @param {Record<string, WorkflowChangedFile['status']>} args.statusMap Map of the file statuses
 * the REST API reports to {@link WorkflowChangedFile} ones. Any other status modifies the file.
 * @param {string} args.headSHA Git object ID of the commit the files are read at.
 * @param {(args: { headSHA: string, paths: string[] }) => Promise<Map<string, string>>}
 * args.fetchFileModes Function to fetch the modes of the given files at the given commit.
 * @returns {Promise<WorkflowChangedFile[]>} Changed files.
 */
export const toChangedFilesWithModes = async (files, { statusMap, headSHA, fetchFileModes }) => {
  const changedFiles = files.map(({ filename, status, previous_filename: previousPath }) => ({
    path: /** @type {string} */ (filename),
    status: statusMap[status] ?? 'modified',
    previousPath: /** @type {string | undefined} */ (previousPath || undefined),
  }));

  const modes = await fetchFileModes({
    headSHA,
    paths: changedFiles.filter(({ status }) => status !== 'removed').map(({ path }) => path),
  });

  return changedFiles.map((file) => ({ ...file, mode: modes.get(file.path) }));
};

/**
 * Get the merge state to report when the pull request’s branch has moved on from the commit on
 * record. Publishing refuses such a pull request outright, as the merge is pinned to that commit,
 * so there’s no point in listing the files of a commit that won’t be merged. The list is reported
 * as complete, or the check would put the refusal down to changes it can’t show instead.
 * @param {WorkflowPullRequest} pullRequest Pull request, with the head commit on record.
 * @param {string} headSHA Commit the branch points at now.
 * @returns {WorkflowMergeState | undefined} State, or `undefined` if the branch hasn’t moved, in
 * which case the files have to be listed.
 */
export const getMovedHeadMergeState = (pullRequest, headSHA) =>
  headSHA === pullRequest.headSHA
    ? undefined
    : { headSHA, onConfiguredBranches: true, files: [], complete: true };

/**
 * Work out the merge state of a pull request from its head commit, as read from the service: no
 * files for a pull request that isn’t between the configured branches, no files either when the
 * branch has moved on from the commit on record (see {@link getMovedHeadMergeState}), and the files
 * changed at the head commit otherwise.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest} args.pullRequest Pull request, with the head commit on record.
 * @param {string | undefined} args.headSHA Commit the pull request’s branch points at now.
 * @param {boolean} args.onConfiguredBranches Whether the pull request goes from a branch of the
 * configured repository into its configured branch.
 * @param {(headSHA: string) => Promise<Pick<WorkflowMergeState, 'files' | 'complete' |
 * 'mergeBaseSHA' | 'conflictingRef'>>} args.listChangedFiles Function to list the files
 * changed at the head commit, and tell whether the list is complete, which commit they’re compared
 * with, and which Git reference keeps them from being listed, if any.
 * @returns {Promise<WorkflowMergeState>} State.
 */
export const resolveMergeState = async ({
  pullRequest,
  headSHA,
  onConfiguredBranches,
  listChangedFiles,
}) => {
  if (!headSHA || !onConfiguredBranches) {
    return { headSHA, onConfiguredBranches: false, files: [], complete: false };
  }

  const movedHeadState = getMovedHeadMergeState(pullRequest, headSHA);

  if (movedHeadState) {
    return movedHeadState;
  }

  return { headSHA, onConfiguredBranches, ...(await listChangedFiles(headSHA)) };
};

/**
 * Check whether the given pull request has been merged, on GitHub or Gitea/Forgejo, whose APIs
 * share the endpoint. It answers with a status rather than a body: `204 No Content` when it has,
 * `404 Not Found` when it hasn’t. Both services answer a merge request for any pull request that
 * can’t be merged with a `405 Method Not Allowed`, the pull request having been merged already
 * included, so this tells that case from a real refusal.
 * @param {RepositoryPath} repository Repository holding the pull request.
 * @param {number} number Pull request number.
 * @returns {Promise<boolean>} `true` if the pull request has been merged.
 * @see https://docs.github.com/en/rest/pulls/pulls#check-if-a-pull-request-has-been-merged
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoPullRequestIsMerged
 */
export const isPullRequestMerged = async (repository, number) => {
  const response = /** @type {Response} */ (
    await fetchAPI(`${getPullRequestPath(repository, number)}/merge`, { responseType: 'raw' })
  );

  return response.ok;
};

/**
 * Reopen a pull request that was closed earlier, on GitHub or Gitea/Forgejo, whose REST APIs share
 * the endpoint. The author of a pull request is allowed to do this, so a contributor doesn’t need
 * write access to the configured repository for it.
 * @param {RepositoryPath} repository Repository holding the pull request.
 * @param {number} number Pull request number.
 * @see https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoEditPullRequest
 */
export const reopenPullRequest = async (repository, number) => {
  await fetchAPI(getPullRequestPath(repository, number), {
    method: 'PATCH',
    body: { state: 'open' },
  });
};

/**
 * Update the description of a pull request on GitHub or Gitea/Forgejo, whose REST APIs share the
 * endpoints. The current description is read first and passed to `transform`, so the rest of it is
 * kept as it is.
 * @param {RepositoryPath} repository Repository holding the pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {(description: string) => string} transform Function to get the new description from the
 * current one, which is an empty string if the pull request has none.
 * @returns {Promise<string>} New description.
 * @see https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request
 * @see https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoEditPullRequest
 */
export const updatePullRequestDescription = async (repository, pullRequest, transform) => {
  const path = getPullRequestPath(repository, pullRequest.number);
  const { body } = /** @type {Record<string, any>} */ (await fetchAPI(path));
  const description = transform(body ?? '');

  await fetchAPI(path, { method: 'PATCH', body: { body: description } });

  return description;
};

/**
 * Approve a pull request on behalf of the signed-in user, on GitHub or Gitea/Forgejo, whose REST
 * APIs share the endpoint, pinned to the head commit the entry was reviewed at.
 * @param {RepositoryPath} repository Repository holding the pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} event Review event that approves it, which the services name differently:
 * `APPROVE` on GitHub, `APPROVED` on Gitea/Forgejo.
 * @param {string} [body] Text of the review, if any.
 * @see https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoCreatePullReview
 */
export const approvePullRequest = async (repository, pullRequest, event, body) => {
  await fetchAPI(`${getPullRequestPath(repository, pullRequest.number)}/reviews`, {
    method: 'POST',
    body: { event, commit_id: pullRequest.headSHA, ...(body ? { body } : {}) },
  });
};

/**
 * Pick the signed-in user’s standing approvals from the reviews of a pull request, as listed by
 * the GitHub or Gitea/Forgejo REST API. GitHub gives a dismissed review a state of its own, while
 * Gitea/Forgejo keeps the state and flags it as dismissed.
 * @param {Record<string, any>[]} reviews Reviews returned by the REST API.
 * @returns {Record<string, any>[]} Approving reviews of the user.
 */
export const findOwnApprovals = (reviews) =>
  reviews.filter(
    ({ state, dismissed, user: reviewer }) =>
      state === 'APPROVED' && !dismissed && reviewer?.login === user.account?.login,
  );

/**
 * Withdraw the signed-in user’s approval of the given pull request on GitHub or Gitea/Forgejo,
 * whose REST APIs share the reviews endpoint: each of their standing approvals is withdrawn the
 * way the service allows.
 * @param {RepositoryPath} repository Repository holding the pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {object} service Service-specific functions.
 * @param {(path: string) => Promise<Record<string, any>[]>} service.listReviews Function to list
 * the reviews at the given path.
 * @param {(path: string) => Promise<unknown>} service.withdrawReview Function to withdraw the
 * review at the given path.
 * @returns {Promise<void>}
 */
export const withdrawOwnApprovals = async (
  repository,
  pullRequest,
  { listReviews, withdrawReview },
) => {
  const { number } = pullRequest;
  const path = `${getPullRequestPath(repository, /** @type {number} */ (number))}/reviews`;
  const reviews = await listReviews(path);

  await Promise.all(findOwnApprovals(reviews).map(({ id }) => withdrawReview(`${path}/${id}`)));
};

/**
 * Close a pull request without merging it, and delete its branch. An Open Authoring draft has no
 * pull request yet, so deleting the branch is all there is to do for it.
 * @param {RepositoryPath} repository Repository holding the pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {object} service Service-specific values.
 * @param {(branch: string) => Promise<void>} service.deleteBranch Function to delete the branch. A
 * contributor’s branch is left in their fork, where they can still use it, as the maintainer can
 * only close the pull request from it.
 * @param {number[]} [service.closedStatuses] HTTP status codes a refusal to close the pull request
 * comes with when there’s nothing left to close, in which case the branch is still deleted.
 * @param {(number: number) => Promise<unknown>} [service.closeRequest] Function to close the pull
 * request. Default: the request GitHub and Gitea/Forgejo take, whose REST APIs share the endpoint.
 * @see https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoEditPullRequest
 */
export const discardPullRequest = async (
  repository,
  pullRequest,
  { deleteBranch, closedStatuses = [], closeRequest },
) => {
  if (pullRequest.number !== undefined) {
    try {
      await (closeRequest
        ? closeRequest(pullRequest.number)
        : fetchAPI(getPullRequestPath(repository, pullRequest.number), {
            method: 'PATCH',
            body: { state: 'closed' },
          }));
    } catch (/** @type {any} */ ex) {
      if (!closedStatuses.includes(ex.cause?.status)) {
        throw ex;
      }
    }
  }

  if (!pullRequest.fork) {
    await deleteBranch(pullRequest.branch);
  }
};

/**
 * Bring an Open Authoring pull request on GitHub or Gitea/Forgejo in line with the given status,
 * for `updateForkStatusWith`. Moving it back to the drafting stage makes it a draft, or a work in
 * progress on Gitea/Forgejo, which keeps it — and the discussion on it — in place while taking it
 * out of the maintainers’ review queue; sending it for review reopens it if it was closed and marks
 * it ready.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {WorkflowStatus} args.status New status.
 * @param {string} [args.state] Pull request state, e.g. `open`. GitHub’s GraphQL API reports it in
 * upper case, which makes no difference.
 * @param {boolean} [args.draft] Whether the pull request is a draft.
 * @param {object} service Service-specific values.
 * @param {RepositoryPath} service.repository Repository holding the pull request.
 * @param {(pullRequest: WorkflowPullRequest, isDraft: boolean) => Promise<void>}
 * service.updateDraftState Function to mark the pull request as a draft or ready for review.
 */
export const applyForkPullRequestStatus = async (
  { pullRequest, status, state, draft },
  { repository, updateDraftState },
) => {
  const normalizedState = state?.toLowerCase();

  if (status === 'draft') {
    if (normalizedState === 'open' && !draft) {
      await updateDraftState(pullRequest, true);
    }
  } else {
    if (normalizedState === 'closed') {
      await reopenPullRequest(repository, /** @type {number} */ (pullRequest.number));
    }

    if (draft) {
      await updateDraftState(pullRequest, false);
    }
  }
};

/**
 * How often, and for how long at most, a pull request set to auto-merge is read while the service
 * waits for its required checks or pipeline. Those take minutes, so the reads are spaced out. The
 * cap is a safety net for a merge that never lands, e.g. one waiting for a check that never
 * reports, or one the service has queued but not carried out.
 */
export const AUTO_MERGE_POLL = { interval: 10000, maxDuration: 60 * 60 * 1000 };

/**
 * Check whether the given error is a client error that won’t go away by itself — the session has
 * ended, or the pull request is gone, say — so there’s no point in sending the request again. The
 * limit on requests having been hit is the exception: that one passes.
 * @param {any} ex Error thrown by `fetchAPI` or `fetchGraphQL`.
 * @returns {boolean} Result.
 */
export const isPermanentClientError = (ex) => {
  const status = ex?.cause?.status;

  return typeof status === 'number' && status >= 400 && status < 500 && status !== 429;
};

/**
 * Cancel the auto-merge of a pull request, reporting a failure rather than throwing it, as a pull
 * request that has just been merged or closed has no auto-merge left to cancel.
 * @param {() => Promise<any>} cancel Function to cancel the auto-merge.
 * @param {string} label Name of the pull request for the message, e.g. `pull request #1`.
 * @returns {Promise<void>}
 */
export const cancelAutoMergeSafely = async (cancel, label) => {
  try {
    await cancel();
  } catch (/** @type {any} */ ex) {
    // eslint-disable-next-line no-console
    console.warn(`Failed to cancel the auto-merge on ${label}.`, ex);
  }
};

/**
 * Wait for the service to merge a pull request that has been set to auto-merge. The pull request is
 * read every so often and handed to `check`, until it’s merged, in which case this resolves, or
 * until it’s clear that the merge won’t happen on its own, or the wait has run out, in which case
 * an error is thrown. The service keeps the auto-merge armed after a failed check, in case it’s
 * re-run by hand, but a merge made that way would happen behind the CMS’s back once it has reported
 * a failure, so the auto-merge is cancelled along with the report: publishing again is what merges
 * the entry from then on. A failed read says nothing about the merge, which the service carries out
 * on its own, so it’s only logged and the wait goes on, unless it’s a client error that asking
 * again won’t fix: see {@link isPermanentClientError}.
 * @template T
 * @param {object} args Arguments.
 * @param {() => Promise<T>} args.read Function to read the pull request.
 * @param {(item: T) => { merged?: boolean, failure?: string | Error, armed?: boolean }} args.check
 * Function to check the pull request read: whether it has been merged, if not, a summary of why it
 * won’t be merged on its own, or the error to throw as is, `undefined` to keep waiting, and whether
 * its auto-merge is still on.
 * @param {() => Promise<any>} args.cancel Function to cancel the auto-merge. A failure is only
 * logged: see {@link cancelAutoMergeSafely}.
 * @param {string} args.label Name of the pull request for the messages, e.g. `pull request #1`.
 * @param {number} [args.deadline] Time to give up at, as a Unix timestamp in milliseconds.
 * @returns {Promise<void>}
 * @throws {Error} When the pull request won’t be merged, or wasn’t within the time allowed.
 */
export const waitForMerge = async (args) => {
  const { read, check, cancel, label, deadline = Date.now() + AUTO_MERGE_POLL.maxDuration } = args;

  if (Date.now() >= deadline) {
    await cancelAutoMergeSafely(cancel, label);

    throw new Error(`Timed out waiting for ${label} to be merged`);
  }

  await sleep(AUTO_MERGE_POLL.interval);

  /** @type {{ item: T } | undefined} */
  let result;

  try {
    result = { item: await read() };
  } catch (/** @type {any} */ ex) {
    if (isPermanentClientError(ex)) {
      throw ex;
    }

    // eslint-disable-next-line no-console
    console.warn(`Failed to read ${label}, still waiting.`, ex);
  }

  if (result) {
    const { merged, failure, armed } = check(result.item);

    if (merged) {
      return;
    }

    if (failure) {
      if (armed) {
        await cancelAutoMergeSafely(cancel, label);
      }

      if (failure instanceof Error) {
        throw failure;
      }

      throw new Error(`${label[0].toUpperCase()}${label.slice(1)} was not merged: ${failure}`);
    }
  }

  await waitForMerge({ ...args, deadline });
};
