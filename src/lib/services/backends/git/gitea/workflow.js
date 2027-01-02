import { unique } from '@sveltia/utils/array';

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchAllPages } from '$lib/services/backends/git/gitea/api';
import { commitChanges } from '$lib/services/backends/git/gitea/commits';
import {
  getBranchRepository,
  getWorkflowRepository,
  isOpenAuthoringConfigured,
} from '$lib/services/backends/git/gitea/fork';
import { fetchPullRequestCommits } from '$lib/services/backends/git/gitea/pull-request-commits';
import {
  createPullRequest,
  deleteBranch,
  fetchBranchHead,
  fetchChangedFiles,
  fetchPullRequestFileContents,
  fetchPullRequestFileList,
  findOpenPullRequest,
  isSameRepositoryPullRequest,
  parseForkPullRequest,
  parsePullRequest,
  resolveChangeSHAs,
  updateDraftState,
  updateLabels,
} from '$lib/services/backends/git/gitea/pull-requests';
import {
  fetchBranchCommit,
  fetchRefSHA,
  repository,
} from '$lib/services/backends/git/gitea/repository';
import {
  addReviewComment,
  fetchReviewActivity,
  fetchReviewerCandidates,
  fetchReviewStates,
  replyToThread,
  resolveThread,
  setReviewerRequest,
  submitReview,
} from '$lib/services/backends/git/gitea/reviews';
import { fetchTreeEntries } from '$lib/services/backends/git/gitea/trees';
import {
  fetchForkPullRequests,
  updateForkStatus,
} from '$lib/services/backends/git/gitea/workflow-fork';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import { checkPublishAllowed } from '$lib/services/backends/git/shared/fork-requests';
import {
  createEntryChangedRefusal,
  TAG_REF_PREFIX,
} from '$lib/services/backends/git/shared/publish-refusal';
import {
  getBranchRef,
  getPullRequestPath,
  getRepositoryPath,
} from '$lib/services/backends/git/shared/repository';
import {
  approvePullRequest,
  assertBranchAtHead,
  commitToNewWorkflowBranch,
  comparePathStates,
  createRequestOpener,
  discardPullRequest,
  fetchBaseBranchHead,
  isPullRequestMerged,
  isSquashMergeEnabled,
  resolveMergeState,
  saveWorkflowBranch,
  toChangedFilesWithModes,
  updateLabelledStatus,
  updatePullRequestDescription,
  withdrawOwnApprovals,
} from '$lib/services/backends/git/shared/workflow';
import {
  fetchOpenRequests,
  forgettingReviews,
  skipsFileContents,
  skipsFiles,
} from '$lib/services/backends/git/shared/workflow-reads';
import { runConcurrently } from '$lib/services/utils/scheduling';
import { encodePathSegments } from '$lib/services/utils/url';
import { getAllStatusLabels } from '$lib/services/workflow/labels';

/**
 * @import { TreeEntry } from '$lib/services/backends/git/gitea/trees';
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
 * Fetch the open pull requests to the configured branch that contributors may have opened from
 * their forks with Open Authoring, for the maintainers to review. A contributor can’t label a pull
 * request on the configured repository, so these are matched by base branch rather than by label,
 * and the ones from forks for an entry picked out by {@link parseForkPullRequest}, which also
 * checks the branch: the base branch filter isn’t available on every Gitea or Forgejo version. The
 * list is weeded here, so a code change from a fork isn’t read again on its own below.
 * @returns {Promise<Record<string, any>[]>} Pull requests returned by the REST API.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoListPullRequests
 */
const fetchForkPullRequestItems = async () => {
  if (!isOpenAuthoringConfigured()) {
    return [];
  }

  const items = await fetchAllPages(
    `${getRepositoryPath(repository)}/pulls?state=open&sort=recentupdate` +
      `&base_branch=${encodeURIComponent(/** @type {string} */ (getBaseBranch(repository)))}`,
  );

  return items.filter((item) => parseForkPullRequest(item));
};

/**
 * Fetch all the open pull requests on the configured repository that carry a CMS status label,
 * along with the changed files. This is the regular flow, used by anyone who can write to the
 * repository; see {@link fetchForkPullRequests} for the Open Authoring one.
 * @returns {Promise<WorkflowPullRequest[]>} Pull requests.
 * @see https://docs.gitea.com/api/next/#tag/issue/operation/issueListLabels
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoListPullRequests
 */
export const fetchLabelledPullRequests = async () => {
  const statusLabels = getAllStatusLabels();

  // The status labels are matched by the API rather than by {@link parsePullRequest}, so the item
  // cap applies to the CMS’s own pull requests instead of the repository’s most recently updated
  // ones, which could otherwise push the unpublished entries out of the result. The pull request
  // endpoint takes label IDs and matches a pull request carrying any of them, so the IDs are looked
  // up first. The issue endpoint takes names instead, but only matches an item carrying all of
  // them, which no pull request does once more than one status label exists
  const labelIds = (await fetchAllPages(`${getRepositoryPath(repository)}/labels`))
    .filter(({ name }) => statusLabels.includes(name))
    .map(({ id }) => id);

  const labelQuery = labelIds.map((id) => `&labels=${id}`).join('');

  const [items, forkItems] = await Promise.all([
    // Without a status label on the repository, no pull request can carry one
    labelIds.length
      ? fetchAllPages(
          `${getRepositoryPath(repository)}/pulls?state=open&sort=recentupdate${labelQuery}`,
        )
      : [],
    fetchForkPullRequestItems(),
  ]);

  // A pull request carrying more than one status label is listed once for each. The list reports
  // the head commit as of the instance’s own reference, which can trail a push by a moment, so each
  // match is read on its own below for the branch’s current head
  const numbers = [
    ...new Set([...items, ...forkItems].map(({ number }) => /** @type {number} */ (number))),
  ];

  /** @type {WorkflowPullRequest[]} */
  const pullRequests = [];
  /**
   * Base branch of each pull request, along with its current commit.
   * @type {Map<WorkflowPullRequest, string>}
   */
  const bases = new Map();

  await runConcurrently(numbers, async (number) => {
    const item = /** @type {Record<string, any>} */ (
      await fetchAPI(getPullRequestPath(repository, number))
    );

    // A pull request from a fork is only listed for review with Open Authoring turned on, even one
    // a maintainer has labelled
    const pullRequest =
      parsePullRequest(item) ??
      (isOpenAuthoringConfigured() ? parseForkPullRequest(item) : undefined);

    if (pullRequest) {
      pullRequests.push(pullRequest);

      // A single pull request reports the commit its base branch points at now
      if (item.base?.sha) {
        bases.set(pullRequest, `${item.base.ref} ${item.base.sha}`);
      }
    }
  });

  pullRequests.sort((a, b) => b.updatedDate.getTime() - a.updatedDate.getTime());

  await runConcurrently(
    pullRequests.filter((pullRequest) => !skipsFiles(pullRequest)),
    async (pullRequest) => {
      await fetchPullRequestFileList(pullRequest, bases.get(pullRequest));

      if (!skipsFileContents()) {
        await fetchPullRequestFileContents(pullRequest);
      }
    },
  );

  return pullRequests;
};

/**
 * Fetch all the unpublished entries of the signed-in user: the pull requests on the configured
 * repository that carry a CMS status label, or, for an Open Authoring contributor, the workflow
 * branches in their fork.
 * @returns {Promise<WorkflowPullRequest[]>} Pull requests.
 */
export const fetchPullRequests = async () =>
  fetchOpenRequests({ fetchLabelled: fetchLabelledPullRequests, fetchFork: fetchForkPullRequests });

/**
 * Fetch the open pull request from the given branch of the configured repository, whichever branch
 * it goes to. This is asked about a branch the CMS doesn’t know a pull request for, so one found
 * here is a pull request the board doesn’t show.
 * @param {string} branch Branch name.
 * @returns {Promise<Record<string, any> | undefined>} Pull request, or `undefined` if none is open
 * from the branch.
 */
const fetchOpenPullRequest = (branch) => findOpenPullRequest(branch, isSameRepositoryPullRequest);

/**
 * Commit the given changes on a workflow branch that no pull request is known for, creating the
 * branch from the configured one; see {@link commitToNewWorkflowBranch} for a branch that already
 * exists.
 * @param {FileChange[]} changes Changes to be committed.
 * @param {CommitOptions} options Commit options, with the workflow branch.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {Error} When the branch exists and a pull request is open from it.
 */
const commitToNewBranch = async (changes, options) => {
  const { branch = '' } = options;
  // The configured branch is resolved by the time anything is saved, so it’s always there. With
  // Open Authoring it names the fork’s copy of the branch, which is where the new branch starts
  const startBranch = /** @type {string} */ (getBaseBranch(repository));
  // A branch created from the start branch starts with the same files, so their SHAs are the ones
  // to commit against
  const freshChanges = await resolveChangeSHAs(changes, { branch: startBranch });

  return commitToNewWorkflowBranch({
    branch,
    // Gitea/Forgejo rejects `new_branch` outright once the branch exists
    branchExistsStatus: 422,
    /**
     * Commit the changes on a branch created from the start branch.
     * @returns {Promise<CommitResults>} Commit results.
     */
    commitFromStart: () => commitChanges(freshChanges, { ...options, startBranch }),
    /**
     * Commit the changes onto the existing branch. The branch has moved on from the configured
     * one, so the SHAs come from the branch itself.
     * @returns {Promise<CommitResults>} Commit results.
     */
    commitOnBranch: async () =>
      commitChanges(await resolveChangeSHAs(changes, { branch }), options),
    /**
     * Look up a pull request open from the branch.
     * @returns {Promise<string | undefined>} Its reference, or `undefined` if there is none.
     */
    findOpenPullRequest: async () => {
      const openPullRequest = await fetchOpenPullRequest(branch);

      return openPullRequest ? `#${openPullRequest.number}` : undefined;
    },
    inUseMessage: 'The workflow branch is in use by another pull request.',
    deleteBranch,
  });
};

/**
 * Commit the given changes onto the branch of an existing pull request. GitHub can be told which
 * commit a commit has to go on top of, but Gitea/Forgejo can’t: a commit lands on whatever the
 * branch points at, and only the files it touches are checked against the blob SHAs it carries. So
 * the branch has to point at the commit the entry was loaded or saved at, which the conflict check
 * has just compared it with, or a commit pushed since — one the board never showed, say, because
 * the instance was still catching up with it — would go out with the save, vouched for by the head
 * recorded afterwards. Without a head on record there’s nothing to compare, which is refused just
 * the same. The blob SHAs are read at that commit too, so a push that lands in the last moment and
 * touches the same files makes the instance refuse the save.
 * @param {FileChange[]} changes Changes to be committed.
 * @param {CommitOptions} options Commit options, with the workflow branch.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {Error} When the branch is gone, or points at another commit than the one on record.
 */
const commitToExistingBranch = async (changes, options, pullRequest) => {
  const { branch = '' } = options;
  const { branch: _name, ...branchRepository } = getBranchRepository(branch);

  const headSHA = await assertBranchAtHead({
    branch,
    headSHA: pullRequest.headSHA,
    fetchBranchHead,
    getBranchRepository,
  });

  // The blob SHAs are read in the repository the branch lives in, where the commit lands. The head
  // goes along, so a commit that lands even though the request fails can be told apart from someone
  // else’s
  return commitChanges(
    await resolveChangeSHAs(changes, { commitSHA: headSHA, repoPath: branchRepository }),
    {
      ...options,
      headOid: headSHA,
    },
  );
};

/**
 * Update the description of the given pull request with the given function.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {(description: string) => string} transform Function to get the new description from the
 * current one.
 * @returns {Promise<string>} New description.
 */
const updateDescription = (pullRequest, transform) =>
  updatePullRequestDescription(repository, pullRequest, transform);

/**
 * Commit the given changes on the workflow branch, creating the branch and the pull request if they
 * don’t exist yet.
 * @param {WorkflowSaveOptions} args Arguments.
 * @returns {Promise<{ commit: CommitResults, pullRequest: WorkflowPullRequest }>} Commit results
 * and the new or updated pull request.
 */
export const savePullRequest = async (args) =>
  saveWorkflowBranch(args, {
    commitToNewBranch,
    commitToExistingBranch,
    createPullRequest,
    updateDescription,
  });

/**
 * Update the pull request’s status label and draft state. A pull request in the `draft` status is
 * kept as a work-in-progress pull request, so it cannot be merged accidentally.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {WorkflowStatus} status New status.
 * @returns {Promise<WorkflowPullRequest>} Updated pull request.
 */
export const updateStatus = (pullRequest, status) =>
  updateLabelledStatus(pullRequest, status, { updateForkStatus, updateLabels, updateDraftState });

/**
 * Approve the pull request on behalf of the signed-in user, pinned to the head commit the entry was
 * reviewed at.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} [body] Text of the review, if any.
 * @returns {Promise<void>}
 */
export const approve = forgettingReviews(
  (pullRequest, /** @type {string | undefined} */ body = undefined) =>
    approvePullRequest(repository, pullRequest, 'APPROVED', body),
);

/**
 * Withdraw the signed-in user’s approval of the pull request by deleting their approving reviews,
 * which a reviewer may do with their own, while dismissing one takes a repository administrator.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<void>}
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoListPullReviews
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoDeletePullReview
 */
export const withdrawApproval = forgettingReviews((pullRequest) =>
  withdrawOwnApprovals(repository, pullRequest, {
    /**
     * List the reviews of the pull request, across all pages.
     * @param {string} path Reviews path.
     * @returns {Promise<Record<string, any>[]>} Reviews.
     */
    listReviews: (path) => /** @type {Promise<Record<string, any>[]>} */ (fetchAllPages(path)),
    /**
     * Delete a review. A deletion comes back as `204 No Content`, which can’t be parsed as JSON, so
     * the response is read as text, while a refusal still throws for the caller to report.
     * @param {string} path Review path.
     * @returns {Promise<unknown>} Response.
     */
    withdrawReview: (path) => fetchAPI(path, { method: 'DELETE', responseType: 'text' }),
  }),
);

/**
 * Map of the file statuses the REST API reports to {@link WorkflowChangedFile} ones. A copy adds a
 * file; `changed` and `unchanged` both modify it, the latter being what a binary file or a change
 * of mode alone is reported as.
 * @type {Record<string, WorkflowChangedFile['status']>}
 */
const REST_FILE_STATUSES = {
  added: 'added',
  copied: 'added',
  deleted: 'removed',
  renamed: 'renamed',
};

/**
 * Fetch the commit the base branch of the configured repository points at. See
 * {@link fetchBaseBranchHead} for why the publish checks don’t go by the branch name.
 * @returns {Promise<string>} Commit SHA.
 */
const fetchBaseSHA = () =>
  fetchBaseBranchHead({
    repository,
    /**
     * Read the head of a branch of the configured repository, not of a contributor’s fork.
     * @param {string} branch Branch name.
     * @returns {Promise<string | undefined>} Commit SHA.
     */
    fetchBranchHead: async (branch) => (await fetchBranchCommit(branch, repository))?.id,
  });

/**
 * Check whether the configured repository has a tag with the given name.
 * @param {string} name Tag name.
 * @returns {Promise<boolean>} Result.
 * @throws {Error} When the request fails for any reason other than the tag not being found.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetTag
 */
const hasTag = async (name) =>
  !!(await fetchAPIOrUndefined(
    `${getRepositoryPath(repository)}/tags/${encodePathSegments(name)}`,
  ));

/**
 * Check whether the configured repository has a tag or branch named like the given commit SHA,
 * which an endpoint taking names would read instead of the commit.
 * @param {string} sha Commit SHA.
 * @returns {Promise<boolean>} Result.
 */
const isShadowed = async (sha) => {
  const [tagged, branchCommit] = await Promise.all([
    hasTag(sha),
    fetchBranchCommit(sha, repository),
  ]);

  return tagged || !!branchCommit;
};

/**
 * Return the given merge base only if it’s known to be on the base branch, as the caller takes
 * anything in it as published. Gitea 1.24 stores a commit of the pull request as the merge base
 * when the branch is pushed to while a tag has the base branch’s name, and keeps it after the tag
 * is deleted. The comparison takes names, and a tag or branch named like either SHA would be
 * compared instead of the commit, so there mustn’t be one.
 * @param {string | undefined} mergeBase Merge base the instance reports.
 * @returns {Promise<string | undefined>} Merge base SHA, or `undefined` if it can’t be trusted.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoCompareDiff
 */
const verifyMergeBase = async (mergeBase) => {
  if (!mergeBase) {
    return undefined;
  }

  const baseSHA = await fetchBaseSHA();

  if ((await Promise.all([baseSHA, mergeBase].map(isShadowed))).some(Boolean)) {
    return undefined;
  }

  // The number of commits the merge base has that the base branch doesn’t
  const { total_commits: ahead } = /** @type {{ total_commits?: number }} */ (
    await fetchAPI(`${getRepositoryPath(repository)}/compare/${baseSHA}...${mergeBase}`)
  );

  return ahead === 0 ? mergeBase : undefined;
};

/**
 * Make sure the files shown for the given pull request are those of its head commit. They’re read
 * by path, and Gitea takes a tag or branch named like the commit SHA over the commit then, so what
 * the user has reviewed can come from another commit.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {Map<string, TreeEntry>} entries Tree entries at the head commit.
 * @throws {Error} A `PUBLISH_REFUSED` error when a file differs.
 */
const assertShownFiles = ({ files }, entries) => {
  const matches = files.every(({ path, sha, deleted }) => {
    const entry = entries.get(path);

    // A file the CMS has just committed can come without a SHA
    return deleted ? !entry : !sha || entry?.sha === sha;
  });

  if (!matches) {
    throw createEntryChangedRefusal();
  }
};

/**
 * Find a Git reference that would be read instead of the given branch when only its name is given,
 * as Git looks for `refs/{name}` first, then for a tag, and only then for a branch. The first takes
 * a name with a slash in it, e.g. `release/v1`, as Git refuses to create `refs/main`.
 * @param {string} branch Branch name.
 * @returns {Promise<string | undefined>} Full name of the reference, if there is one.
 * @see https://git-scm.com/docs/gitrevisions
 */
const findConflictingRef = async (branch) => {
  const ref = `refs/${branch}`;
  const [sha, tagged] = await Promise.all([fetchRefSHA(ref, repository), hasTag(branch)]);

  if (sha) {
    return ref;
  }

  return tagged ? `${TAG_REF_PREFIX}${branch}` : undefined;
};

/**
 * List the files the given pull request changes, unless another Git reference is read instead of
 * the base branch, as the instance doesn’t list them properly then. The reference is looked up both
 * before and after the list is read.
 * @param {number} number Pull request number.
 * @param {string} headSHA Head commit.
 * @returns {Promise<{ files: Record<string, any>[], complete: boolean, conflictingRef?: string }>}
 * Files, whether the list is complete, and the full name of the reference, if there is one.
 */
const fetchUnambiguousFiles = async (number, headSHA) => {
  const baseBranch = /** @type {string} */ (getBaseBranch(repository));
  let conflictingRef = await findConflictingRef(baseBranch);

  if (!conflictingRef) {
    const list = await fetchChangedFiles(number, headSHA);

    conflictingRef = await findConflictingRef(baseBranch);

    if (!conflictingRef) {
      return list;
    }
  }

  return { files: [], complete: false, conflictingRef };
};

/**
 * Read the pull request afresh right before it’s merged: where it goes, the commit its branch
 * points at, and the files it changes as of that commit. The merge is pinned to the commit, so the
 * files describe exactly what the merge would bring in, even if the branch moves on meanwhile.
 *
 * A Git reference that keeps the files from being listed is reported, which refuses the merge: see
 * {@link fetchUnambiguousFiles}. The merge base is only passed on once checked: see
 * {@link verifyMergeBase}.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<WorkflowMergeState>} State.
 * @throws {Error} See {@link assertShownFiles}.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetPullRequest
 */
export const fetchMergeState = async (pullRequest) => {
  const { number } = /** @type {{ number: number }} */ (pullRequest);

  // The head commit of a single pull request is the branch’s own, read when asked
  const item = /** @type {Record<string, any>} */ (
    await fetchAPI(getPullRequestPath(repository, number))
  );

  const headSHA = /** @type {string | undefined} */ (item.head?.sha);

  // The pull request is read from the configured repository, which is its base repository by
  // definition. Its name isn’t compared: the instance redirects a renamed repository, whose new
  // name the pull request would carry
  const onConfiguredBranches =
    item.base?.ref === getBaseBranch(repository) && isSameRepositoryPullRequest(item);

  return resolveMergeState({
    pullRequest,
    headSHA,
    onConfiguredBranches,
    /**
     * List the files the pull request changes at the head commit.
     * @param {string} sha Head commit.
     * @returns {Promise<Omit<WorkflowMergeState, 'headSHA' | 'onConfiguredBranches'>>} Files,
     * whether the list is complete, the commit they’re compared with, and the Git reference in the
     * way, if there is one.
     */
    listChangedFiles: async (sha) => {
      const { files, complete, conflictingRef } = await fetchUnambiguousFiles(number, sha);

      if (conflictingRef) {
        return { files: [], complete, conflictingRef };
      }

      return {
        files: await toChangedFilesWithModes(files, {
          statusMap: REST_FILE_STATUSES,
          headSHA: sha,
          /**
           * Get the modes of the files, which the changed file list leaves out, from the trees
           * holding them, and check the files shown on the way.
           * @param {{ paths: string[] }} args Arguments.
           * @returns {Promise<Map<string, string>>} Map of file path to its mode.
           */
          fetchFileModes: async ({ paths }) => {
            const [entries] = await fetchTreeEntries({
              repoPath: repository,
              commitSHAs: [sha],
              paths: unique([...paths, ...pullRequest.files.map(({ path }) => path)]),
            });

            assertShownFiles(pullRequest, entries);

            return new Map([...entries].map(([path, { mode }]) => [path, mode]));
          },
        }),
        complete,
        mergeBaseSHA: await verifyMergeBase(item.merge_base),
      };
    },
  });
};

/**
 * Find which of the given files are the same at the given commit as on the base branch, by
 * comparing both the mode and the Git object ID of their tree entries, so that a file turned into a
 * symbolic link with the same blob isn’t missed. A submodule is compared the same way. Also find
 * those missing from both. The trees are read by SHA: see {@link fetchTreeEntries}.
 * @param {object} args Arguments.
 * @param {string} args.headSHA Git object ID of the commit.
 * @param {string[]} args.paths File paths.
 * @returns {Promise<{ identical: string[], missing: string[] }>} See {@link comparePathStates}.
 */
export const fetchUnchangedPaths = async ({ headSHA, paths }) => {
  const baseSHA = await fetchBaseSHA();

  const [base, head] = (
    await fetchTreeEntries({ repoPath: repository, commitSHAs: [baseSHA, headSHA], paths })
  ).map(
    (entries) => new Map([...entries].map(([path, { mode, sha }]) => [path, `${mode} ${sha}`])),
  );

  return comparePathStates(paths, base, head);
};

/**
 * Merge the pull request and delete the workflow branch. The merge is pinned to the commit the
 * entry was loaded or saved at, so a commit pushed to the branch since — after the entry has been
 * reviewed — makes the instance refuse the merge rather than take it along unseen.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoMergePullRequest
 */
export const publish = async (pullRequest) => {
  checkPublishAllowed();

  const { number } = pullRequest;
  const squash = isSquashMergeEnabled();

  // A successful merge comes back as `200 OK` with an empty body, which can’t be parsed as JSON, so
  // the response is taken as is and the error case is handled here
  const response = /** @type {Response} */ (
    await fetchAPI(`${getPullRequestPath(repository, number)}/merge`, {
      method: 'POST',
      responseType: 'raw',
      body: {
        // These fields were named in Pascal case until Gitea gave them snake case JSON names. A
        // current Gitea accepts either spelling, while an older one and Forgejo only take the
        // original names
        Do: squash ? 'squash' : 'merge',
        MergeTitleField: pullRequest.title,
        MergeMessageField: '',
        // Answered with `409 Conflict` when the branch points elsewhere
        head_commit_id: pullRequest.headSHA,
      },
    })
  );

  // Everything that stops a merge comes back as `405 Method Not Allowed`, including the pull
  // request having been merged already — by a maintainer working on the instance while this board
  // was open, say. That’s the outcome the user asked for, so it’s the branch cleanup below that’s
  // left to do rather than an error to report. Anything else the status covers, such as a failing
  // check or a conflict, is a real refusal
  if (
    response.status === 405 &&
    (await isPullRequestMerged(repository, /** @type {number} */ (number)))
  ) {
    await deleteBranch(pullRequest.branch);

    return;
  }

  if (!response.ok) {
    const { message } = await response.json().catch(() => ({}));

    throw new Error('Failed to merge the pull request', {
      cause: { status: response.status, message },
    });
  }

  await deleteBranch(pullRequest.branch);
};

/**
 * Close the pull request without merging it, and delete the workflow branch.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<void>}
 */
export const discard = (pullRequest) =>
  discardPullRequest(repository, pullRequest, {
    deleteBranch,
    // The pull request was merged after the board was loaded, which the instance reports as a
    // precondition failure on any state change. There’s nothing left to close, and the branch is
    // still worth tidying up, so carry on
    closedStatuses: [412],
  });

/**
 * Create the branch of a change set from the head of the base branch. An Open Authoring
 * contributor’s is created in their fork, from the fork’s own copy of the base branch, which
 * signing in has just synced, as the instance can’t start a branch from a commit of another
 * repository.
 * @param {string} branch Branch name.
 */
export const createBranch = async (branch) => {
  await fetchAPI(`${getRepositoryPath(getWorkflowRepository())}/branches`, {
    method: 'POST',
    body: { new_branch_name: branch, old_ref_name: getBranchRef(getBaseBranch(repository)) },
  });
};

/**
 * Open the pull request of a change set.
 */
export const openRequest = createRequestOpener(createPullRequest);

/**
 * Gitea/Forgejo’s Editorial Workflow implementation.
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
