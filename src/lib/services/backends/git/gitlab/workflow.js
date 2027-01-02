import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { FETCH_BLOB_IDS_QUERY, fetchBlobNodes } from '$lib/services/backends/git/gitlab/blobs';
import { commitChanges } from '$lib/services/backends/git/gitlab/commits';
import { getBranchRepository } from '$lib/services/backends/git/gitlab/fork';
import {
  createPullRequest,
  deleteBranch,
  draftTitle,
  fetchBranchHead,
  fetchPullRequests as fetchLabelledPullRequests,
  fetchMergeRequest,
  fetchOpenMergeRequests,
  getMergeRequestPath,
  updateDescription,
} from '$lib/services/backends/git/gitlab/merge-requests';
import { fetchPullRequestCommits } from '$lib/services/backends/git/gitlab/pull-request-commits';
import {
  fetchProjectBranchHead,
  getProjectId,
  repository,
} from '$lib/services/backends/git/gitlab/repository';
import {
  addReviewComment,
  fetchApprovalState,
  fetchReviewActivity,
  fetchReviewerCandidates,
  fetchReviewStates,
  replyToThread,
  resolveThread,
  setReviewerRequest,
  submitReview,
  withdrawApproval,
} from '$lib/services/backends/git/gitlab/reviews';
import {
  fetchForkPullRequests,
  updateForkStatus,
} from '$lib/services/backends/git/gitlab/workflow-fork';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { isDeadlineExceeded } from '$lib/services/backends/git/shared/commit-errors';
import { assertBranchNotMoved } from '$lib/services/backends/git/shared/commits';
import { checkPublishAllowed } from '$lib/services/backends/git/shared/fork-requests';
import { pollUntil, SETTLE_POLL } from '$lib/services/backends/git/shared/poll';
import { getBranchRef } from '$lib/services/backends/git/shared/repository';
import {
  assertBranchAtHead,
  commitToNewWorkflowBranch,
  comparePathStates,
  createRequestOpener,
  discardPullRequest,
  fetchBaseBranchHead,
  getMovedHeadMergeState,
  isSquashMergeEnabled,
  saveWorkflowBranch,
  waitForMerge,
} from '$lib/services/backends/git/shared/workflow';
import { fetchOpenRequests } from '$lib/services/backends/git/shared/workflow-reads';
import { getAllStatusLabels, getStatusLabel } from '$lib/services/workflow/labels';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

/**
 * @import {
 * CommitOptions,
 * CommitResults,
 * FileChange,
 * WorkflowChangedFile,
 * WorkflowMergeState,
 * WorkflowPullRequest,
 * WorkflowSaveOptions,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Merge statuses GitLab reports while its mergeability check is queued or running. The check runs
 * in the background once a merge request is created or pushed to, so one of these is what a merge
 * request opened or updated a moment ago answers with; the real status follows once the check is
 * done. Approval rules are re-synced in the background as well, on a project that has them.
 * @see https://docs.gitlab.com/api/merge_requests/#merge-status
 */
const TRANSIENT_MERGE_STATUSES = ['preparing', 'unchecked', 'checking', 'approvals_syncing'];
/**
 * How many times, and how often, the merge status is read while it’s transient. The check
 * usually takes a second or two.
 */
const MERGE_STATUS_POLL = SETTLE_POLL;
/**
 * Merge statuses under which a merge request set to auto-merge is still expected to merge on its
 * own: the pipeline hasn’t finished, the mergeability check is being redone once it has, or the
 * merge itself is queued. Anything else — `ci_must_pass` once the pipeline has failed, say — means
 * GitLab is done waiting, even though the auto-merge stays armed in case a job is retried by hand.
 * @see https://docs.gitlab.com/user/project/merge_requests/auto_merge/
 */
const AUTO_MERGE_WAIT_STATUSES = [...TRANSIENT_MERGE_STATUSES, 'ci_still_running', 'mergeable'];
/**
 * How many times, and how often, a merge request is read before it’s merged while its head trails
 * the branch. GitLab refreshes a merge request in the background after a push to its branch, which
 * usually takes a second or two, and refuses to merge it pinned to the new commit until then.
 */
const MERGE_REQUEST_REFRESH_POLL = SETTLE_POLL;

/**
 * Fetch all the unpublished entries the signed-in user has in progress.
 * @returns {Promise<WorkflowPullRequest[]>} Merge requests.
 */
export const fetchPullRequests = async () =>
  fetchOpenRequests({ fetchLabelled: fetchLabelledPullRequests, fetchFork: fetchForkPullRequests });

/**
 * Commit the given changes on a workflow branch that no merge request is known for, creating the
 * branch from the configured one; see {@link commitToNewWorkflowBranch} for a branch that already
 * exists.
 * @param {FileChange[]} changes Changes to be committed.
 * @param {CommitOptions} options Commit options, with the workflow branch.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {Error} When the branch exists and a merge request is open from it.
 */
const commitToNewBranch = async (changes, options) => {
  const { branch = '' } = options;
  const startBranch = getBaseBranch(repository);

  return commitToNewWorkflowBranch({
    branch,
    // GitLab rejects `start_branch` outright once the branch exists
    branchExistsStatus: 400,
    /**
     * Commit the changes on a branch created from the start branch.
     * @returns {Promise<CommitResults>} Commit results.
     */
    commitFromStart: () => commitChanges(changes, { ...options, startBranch }),
    /**
     * Commit the changes onto the existing branch.
     * @returns {Promise<CommitResults>} Commit results.
     */
    commitOnBranch: () => commitChanges(changes, options),
    /**
     * Look up a merge request open from the branch.
     * @returns {Promise<string | undefined>} Its reference, or `undefined` if there is none.
     */
    findOpenPullRequest: async () => {
      const [openMergeRequest] = await fetchOpenMergeRequests(branch);

      return openMergeRequest ? `!${openMergeRequest.iid}` : undefined;
    },
    inUseMessage: 'The workflow branch is in use by another merge request.',
    deleteBranch,
  });
};

/**
 * Commit the given changes onto the branch of an existing merge request. An entry’s branch is named
 * after the entry, not the editor, so someone else can push to it too, and GitLab can’t be told
 * which commit a commit has to go on top of: it lands on whatever the branch points at. So the
 * branch has to point at the commit the entry was loaded or saved at, which the conflict check has
 * just compared it with, or a commit pushed since would go out with the save, vouched for by the
 * head recorded afterwards. Without a head on record there’s nothing to compare, which is refused
 * just the same. The head also goes with the commit as the last commit of each file it changes, so
 * a push that lands in the last moment and touches the same files makes GitLab refuse the save.
 * @param {FileChange[]} changes Changes to be committed.
 * @param {CommitOptions} options Commit options, with the workflow branch.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {Error} When the branch is gone, or points at another commit than the one on record.
 */
const commitToExistingBranch = async (changes, options, pullRequest) => {
  const { branch = '' } = options;

  const headSHA = await assertBranchAtHead({
    branch,
    headSHA: pullRequest.headSHA,
    fetchBranchHead,
    getBranchRepository,
  });

  try {
    return await commitChanges(changes, { ...options, headOid: headSHA });
  } catch (/** @type {any} */ ex) {
    // GitLab refuses a file changed since with a 400 Bad Request, like any other invalid request. A
    // deadline isn’t a refusal, though: Gitaly may still make the commit after the branch has been
    // checked for it, which would then be taken for a colleague’s change
    if (ex.cause?.status === 400 && !isDeadlineExceeded(ex)) {
      const branchHead = await fetchBranchHead(branch).catch(() => undefined);

      // A branch that is gone, or can’t be looked up, is left to the original error
      if (branchHead) {
        await assertBranchNotMoved(headSHA, async () => ({ hash: branchHead }));
      }
    }

    throw ex;
  }
};

/**
 * Update the merge request’s status label and draft state. A merge request in the `draft` status is
 * kept as a GitLab draft, so it cannot be merged accidentally. GitLab stores the draft state in the
 * title, so the title is rewritten along with the labels in a single request.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @param {WorkflowStatus} status New status.
 * @returns {Promise<WorkflowPullRequest>} Updated merge request.
 * @see https://docs.gitlab.com/api/merge_requests/#edit-merge-request
 */
export const updateStatus = async (pullRequest, status) => {
  if (openAuthoring.current) {
    return updateForkStatus(pullRequest, status);
  }

  const newLabel = getStatusLabel(status);
  const isDraft = status === 'draft';
  const title = draftTitle.format(pullRequest.title, isDraft);

  await fetchAPI(getMergeRequestPath(pullRequest.number), {
    method: 'PUT',
    body: {
      title,
      // Use `add_labels`/`remove_labels` instead of `labels`, so any label added outside the CMS is
      // preserved. The new label must not be in the removal list, or GitLab would drop it.
      add_labels: newLabel,
      remove_labels: getAllStatusLabels()
        .filter((label) => label !== newLabel)
        .join(','),
    },
  });

  return { ...pullRequest, status, updatedDate: new Date() };
};

/**
 * Approve the merge request on behalf of the signed-in user, pinned to the head commit the entry
 * was reviewed at: GitLab refuses the approval if the branch has moved on since. GitLab answers an
 * approval the user has already given, e.g. after moving the entry back and forth, with 401
 * Unauthorized, which would be taken for an expired token and refresh it, so the approval state is
 * checked first. The text of the review goes in a note, which is posted even when there is nothing
 * to approve, so it isn’t lost.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @param {string} [body] Text of the review, if any.
 * @see https://docs.gitlab.com/api/merge_request_approvals/
 */
export const approve = async (pullRequest, body) => {
  const path = getMergeRequestPath(pullRequest.number);
  const { hasApproved, canApprove } = await fetchApprovalState(path);

  if (!hasApproved && canApprove !== false) {
    await fetchAPI(`${path}/approve`, { method: 'POST', body: { sha: pullRequest.headSHA } });
  }

  if (body) {
    await addReviewComment(pullRequest, body);
  }
};

export { withdrawApproval };

/**
 * Commit the given changes on the workflow branch, creating the branch and the merge request if
 * they don’t exist yet.
 * @param {WorkflowSaveOptions} args Arguments.
 * @returns {Promise<{ commit: CommitResults, pullRequest: WorkflowPullRequest }>} Commit results
 * and the new or updated merge request.
 */
export const savePullRequest = async (args) =>
  saveWorkflowBranch(args, {
    commitToNewBranch,
    commitToExistingBranch,
    createPullRequest,
    updateDescription,
  });

/**
 * Fetch the merge request’s state and detailed merge status, which names the single check that
 * stands in the way of an immediate merge, e.g. `ci_still_running`. A transient status is polled
 * until it settles or the attempts run out, in which case the transient status is returned as is.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<{ state: string | undefined, status: string | undefined }>} State, e.g.
 * `merged`, and detailed merge status.
 * @see https://docs.gitlab.com/api/merge_requests/#merge-status
 */
const fetchMergeStatus = (pullRequest) =>
  pollUntil(
    async () => {
      const { state, detailed_merge_status: status } = await fetchMergeRequest(pullRequest);

      return { state, status };
    },
    ({ status }) => !TRANSIENT_MERGE_STATUSES.includes(status),
    MERGE_STATUS_POLL,
  );

/**
 * Wait for GitLab to merge a merge request that has been set to auto-merge: see
 * {@link waitForMerge}. The merge won’t happen on its own once the pipeline has failed, a new
 * commit has cancelled the auto-merge, or the merge request has been closed. Those are reported as
 * errors, so the entry stays on the Editorial Workflow board rather than being taken for published.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<void>}
 * @throws {Error} When the merge request won’t be merged, or wasn’t within the time allowed.
 * @see https://github.com/sveltia/sveltia-cms/issues/992
 * @see https://docs.gitlab.com/api/merge_requests/#cancel-merge-when-pipeline-succeeds
 */
const waitForAutoMerge = (pullRequest) =>
  waitForMerge({
    /**
     * Read the merge request.
     * @returns {Promise<Record<string, any>>} Merge request returned by the REST API.
     */
    read: () => fetchMergeRequest(pullRequest),
    /**
     * Check the merge request read.
     * @param {Record<string, any>} mergeRequest Merge request returned by the REST API.
     * @returns {{ merged?: boolean, failure?: string, armed?: boolean }} Result.
     */
    check: (mergeRequest) => {
      if (!mergeRequest) {
        return {};
      }

      const {
        state,
        merge_when_pipeline_succeeds: autoMerge,
        detailed_merge_status: status,
      } = mergeRequest;

      const armed = state === 'opened' && !!autoMerge;

      return {
        merged: state === 'merged',
        // `locked` is the merge in progress
        failure:
          state === 'locked' || (armed && AUTO_MERGE_WAIT_STATUSES.includes(status))
            ? undefined
            : `${state}, ${status}, auto-merge ${autoMerge ? 'on' : 'off'}`,
        armed,
      };
    },
    /**
     * Cancel the auto-merge.
     * @returns {Promise<any>} Result.
     */
    cancel: () =>
      fetchAPI(`${getMergeRequestPath(pullRequest.number)}/cancel_merge_when_pipeline_succeeds`, {
        method: 'POST',
      }),
    label: `merge request !${pullRequest.number}`,
  });

/**
 * Number of files past which GitLab cuts a comparison short by default, without saying so.
 * @see https://docs.gitlab.com/administration/diff_limits/
 */
const MAX_COMPARE_FILES = 1000;

/**
 * Get how the given diff changes its file.
 * @param {Record<string, any>} diff Diff returned by the REST API.
 * @returns {WorkflowChangedFile['status']} Status.
 */
const getDiffStatus = (diff) => {
  if (diff.new_file) {
    return 'added';
  }

  if (diff.deleted_file) {
    return 'removed';
  }

  return diff.renamed_file ? 'renamed' : 'modified';
};

/**
 * Read the merge request afresh right before it’s merged, along with the commit its branch points
 * at. GitLab refreshes a merge request in the background after a push, so its head can trail the
 * branch for a moment, e.g. right after a save, and a merge pinned to the branch head is refused
 * until it has caught up. While the branch still points at the commit on record, the merge request
 * is read again until it does, up to a limit. A branch that has moved on from the commit on record
 * is refused by the check before publishing anyway, so there’s no point in waiting for that.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<{ item: Record<string, any>, branchHead: string | undefined }>} Merge request
 * returned by the REST API, and the branch head, or `undefined` if the merge request isn’t
 * merged into the configured branch from one of this project’s branches, or has no head.
 * @see https://docs.gitlab.com/api/merge_requests/#get-single-mr
 */
const fetchRefreshedMergeRequest = (pullRequest) =>
  pollUntil(
    async () => {
      const item = await fetchMergeRequest(pullRequest);

      const {
        sha,
        target_branch: targetBranch,
        source_project_id: sourceId,
        target_project_id: targetId,
      } = item;

      if (!sha || targetBranch !== getBaseBranch(repository) || sourceId !== targetId) {
        return { item, branchHead: undefined };
      }

      // A branch that’s gone leaves the merge request’s head as the only one there is
      const branchHead = (await fetchBranchHead(pullRequest.branch)) ?? sha;

      return { item, branchHead };
    },
    ({ item, branchHead }) =>
      branchHead === undefined || branchHead === item.sha || branchHead !== pullRequest.headSHA,
    MERGE_REQUEST_REFRESH_POLL,
  );

/**
 * Fetch the commit the base branch of the configured project points at. See
 * {@link fetchBaseBranchHead} for why the publish checks don’t go by the branch name.
 * @returns {Promise<string>} Commit SHA.
 */
const fetchBaseSHA = () =>
  fetchBaseBranchHead({
    repository,
    /**
     * Read the head of a branch of the configured project, not of a contributor’s fork.
     * @param {string} branch Branch name.
     * @returns {Promise<string | undefined>} Commit SHA.
     */
    fetchBranchHead: (branch) => fetchProjectBranchHead(branch, repository),
  });

/**
 * Read the merge request afresh right before it’s merged. The files are listed by comparing the
 * configured branch with the very commit the branch points at, rather than read off the merge
 * request, so they describe exactly what a merge pinned to that commit would bring in, even if the
 * branch moves on meanwhile. The comparison can stop short of the whole list on a large change,
 * which the merge request’s own count of changes tells, as long as it’s up to date with the branch.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<WorkflowMergeState>} State.
 * @see https://docs.gitlab.com/api/repositories/#compare-branches-tags-or-commits
 */
export const fetchMergeState = async (pullRequest) => {
  const { item, branchHead: headSHA } = await fetchRefreshedMergeRequest(pullRequest);

  if (!headSHA) {
    return { headSHA: item.sha, onConfiguredBranches: false, files: [], complete: false };
  }

  const movedHeadState = getMovedHeadMergeState(pullRequest, headSHA);

  if (movedHeadState) {
    return movedHeadState;
  }

  const baseSHA = await fetchBaseSHA();

  const { diffs = [] } = /** @type {{ diffs?: Record<string, any>[] }} */ (
    await fetchAPI(
      `/projects/${getProjectId()}/repository/compare` +
        `?from=${encodeURIComponent(baseSHA)}` +
        `&to=${encodeURIComponent(headSHA)}&straight=false`,
    )
  );

  // `changes_count` is a string, which reads like `1000+` past GitLab’s limit, and is missing
  // while the merge request’s diff is still being worked out, or describes another commit while the
  // merge request trails the branch. The comparison is then all there is to go by, and one that
  // reaches GitLab’s default limit on files may have been cut short
  const upToDate = item.sha === headSHA;
  const changesCount = upToDate ? item.changes_count : undefined;
  const count = changesCount === null || changesCount === undefined ? undefined : `${changesCount}`;

  const complete =
    count === undefined
      ? diffs.length < MAX_COMPARE_FILES
      : !count.endsWith('+') && diffs.length >= Number(count);

  return {
    headSHA,
    onConfiguredBranches: true,
    files: diffs.map((diff) => ({
      path: diff.new_path,
      status: getDiffStatus(diff),
      previousPath: diff.renamed_file ? diff.old_path : undefined,
      mode: diff.deleted_file ? undefined : diff.b_mode,
    })),
    complete,
    mergeBaseSHA: upToDate ? item.diff_refs?.base_sha : undefined,
  };
};

/**
 * Find which of the given files are the same at the given commit as on the configured branch, by
 * comparing both the mode and the Git object ID of their blobs, so that a file turned into a
 * symbolic link with the same blob isn’t missed. A submodule is compared the same way. Also find
 * those missing from both.
 * @param {object} args Arguments.
 * @param {string} args.headSHA Git object ID of the commit.
 * @param {string[]} args.paths File paths.
 * @returns {Promise<{ identical: string[], missing: string[] }>} See {@link comparePathStates}.
 * @see https://docs.gitlab.com/api/graphql/reference/#repositoryblob
 */
export const fetchUnchangedPaths = async ({ headSHA, paths }) => {
  const baseSHA = await fetchBaseSHA();

  const [base, head] = await Promise.all(
    [baseSHA, headSHA].map(async (branch) => {
      const nodes = await fetchBlobNodes(paths, FETCH_BLOB_IDS_QUERY, { branch });

      return new Map(
        nodes.map((/** @type {any} */ { path, oid, mode }) => [path, `${mode} ${oid}`]),
      );
    }),
  );

  return comparePathStates(paths, base, head);
};

/**
 * Deal with GitLab’s refusal to merge the merge request right away. GitLab answers 405 Method Not
 * Allowed whenever the merge request can’t be merged right away, whatever the reason, so its
 * detailed merge status is read to tell them apart, waiting for it to settle.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest} args.pullRequest Merge request.
 * @param {string} args.path API path of the merge request’s merge endpoint.
 * @param {Record<string, any>} args.body Request body the merge was made with.
 * @param {Error} args.refusal Error the merge was refused with, which is thrown again when there’s
 * nothing to be made of it.
 * @returns {Promise<boolean>} Whether the workflow branch is left for the caller to delete. It
 * isn’t once the merge request is set to auto-merge, as GitLab removes the branch along with the
 * merge, and deleting it would close the merge request instead.
 * @throws {Error} When the merge request won’t be merged.
 */
const mergeRefusedMergeRequest = async ({ pullRequest, path, body, refusal }) => {
  const { state, status } = await fetchMergeStatus(pullRequest);

  // It has been merged already — by a maintainer on GitLab while this board was open, say. That’s
  // the outcome the user asked for, so it’s the branch cleanup that’s left to do rather than an
  // error to report
  if (state === 'merged') {
    return true;
  }

  // What held the merge back may have passed by the time the status settles, such as the
  // mergeability check GitLab runs after a push, which locks the merge request meanwhile. The
  // merge is then made once more, pinned to the same commit, so a push made since can’t slip in
  if (status === 'mergeable') {
    await fetchAPI(path, { method: 'PUT', body });

    return true;
  }

  // The detailed status tells a running pipeline from a real blocker, such as a conflict.
  // Auto-merge would take a blocked merge request as well, but it would sit there unmerged while
  // the CMS reports the entry as published, so anything else stays an error
  if (status !== 'ci_still_running') {
    throw refusal;
  }

  // `merge_when_pipeline_succeeds` is the pre-17.11 name of `auto_merge`, which a self-managed
  // instance may still be on. GitLab reads either, so both are sent
  await fetchAPI(path, {
    method: 'PUT',
    body: { ...body, auto_merge: true, merge_when_pipeline_succeeds: true },
  });

  // The merge request stays open until the pipeline passes
  await waitForAutoMerge(pullRequest);

  return false;
};

/**
 * Merge the merge request and delete the workflow branch. A project or group can require the merge
 * request’s pipeline to succeed before it can be merged; the group-level setting is not exposed by
 * the project API. In that case, GitLab refuses an immediate merge while the pipeline is running,
 * which is likely right after the merge request is opened — always so for a deletion, which can be
 * published as soon as it’s created — so the merge request is set to auto-merge instead, and GitLab
 * merges it once the pipeline has passed. Scheduling the merge is not the same as making it: the
 * pipeline can still fail, so this resolves only once the merge has landed.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @see https://docs.gitlab.com/api/merge_requests/#merge-a-merge-request
 * @see https://github.com/sveltia/sveltia-cms/issues/989
 */
export const publish = async (pullRequest) => {
  checkPublishAllowed();

  const squash = isSquashMergeEnabled();
  const path = `${getMergeRequestPath(pullRequest.number)}/merge`;

  const body = {
    squash,
    should_remove_source_branch: true,
    // A group or instance can require the source branch’s current HEAD SHA on this call; without
    // it, the merge fails with `SHA must be provided when merging` even though the branch is up
    // to date.
    // @see https://github.com/decaporg/decap-cms/issues/7963
    // @see https://docs.gitlab.com/user/group/manage/#require-a-commit-sha-on-the-merge-requests-api
    ...(pullRequest.headSHA ? { sha: pullRequest.headSHA } : {}),
    ...(squash
      ? { squash_commit_message: pullRequest.title }
      : { merge_commit_message: pullRequest.title }),
  };

  // GitLab removes the branch itself along with a merge made once the pipeline has passed
  let branchLeft = true;

  try {
    await fetchAPI(path, { method: 'PUT', body });
  } catch (/** @type {any} */ ex) {
    if (ex.cause?.status !== 405) {
      throw ex;
    }

    branchLeft = await mergeRefusedMergeRequest({ pullRequest, path, body, refusal: ex });
  }

  if (branchLeft) {
    await deleteBranch(pullRequest.branch);
  }
};

/**
 * Close the merge request without merging it, and delete the workflow branch: see
 * {@link discardPullRequest}.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<void>}
 * @see https://docs.gitlab.com/api/merge_requests/#edit-merge-request
 */
export const discard = (pullRequest) =>
  discardPullRequest(repository, pullRequest, {
    deleteBranch,
    /**
     * Close the merge request, which GitLab takes as an event rather than a new state.
     * @param {number} number Merge request number.
     * @returns {Promise<unknown>} Response.
     */
    closeRequest: (number) =>
      fetchAPI(getMergeRequestPath(number), { method: 'PUT', body: { state_event: 'close' } }),
  });

/**
 * Create the branch of a change set from the head of the base branch.
 *
 * An Open Authoring contributor’s branch isn’t created here: GitLab can’t sync a fork, and its
 * branches API can’t start a branch from another project, so the branch would start from a stale
 * copy of the base branch. It’s created along with the first commit instead, and the set reads the
 * base branch until then: see `commitChanges()`.
 * @param {string} branch Branch name.
 */
export const createBranch = async (branch) => {
  if (openAuthoring.current) {
    return;
  }

  await fetchAPI(`/projects/${getProjectId()}/repository/branches`, {
    method: 'POST',
    body: { branch, ref: getBranchRef(getBaseBranch(repository)) },
  });
};

/**
 * Open the pull request of a change set.
 */
export const openRequest = createRequestOpener(createPullRequest);

/**
 * GitLab’s Editorial Workflow implementation.
 * @type {import('$lib/types/private').WorkflowBackendService}
 */
export default {
  fetchPullRequests,
  savePullRequest,
  updateStatus,
  approve,
  withdrawApproval,
  fetchBranchHead,
  fetchMergeState,
  fetchUnchangedPaths,
  fetchPullRequestCommits,
  publish,
  discard,
  createBranch,
  openRequest,
  deleteBranch,
  fetchReviewStates,
  fetchReviewActivity,
  submitReview,
  addReviewComment,
  replyToThread,
  resolveThread,
  fetchReviewerCandidates,
  setReviewerRequest,
};
