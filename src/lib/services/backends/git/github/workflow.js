import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { mergeRefusedPullRequest } from '$lib/services/backends/git/github/auto-merge';
import { commitChanges } from '$lib/services/backends/git/github/commits';
import {
  getBranchRepository,
  getWorkflowRepository,
  isOpenAuthoringConfigured,
} from '$lib/services/backends/git/github/fork';
import { fetchAliasedBatch } from '$lib/services/backends/git/github/graphql';
import { fetchPullRequestCommits } from '$lib/services/backends/git/github/pull-request-commits';
import {
  createPullRequest,
  deleteBranch,
  fetchBranchHead,
  fetchPullRequestFileList,
  fetchPullRequestFiles,
  MAX_ITEMS,
  parseAuthor,
  parseFileNodes,
  updateDraftState,
  updateLabels,
} from '$lib/services/backends/git/github/pull-requests';
import { repository } from '$lib/services/backends/git/github/repository';
import {
  addReviewComment,
  fetchReviewActivity,
  fetchReviewerCandidates,
  fetchReviewStates,
  replyToThread,
  resolveThread,
  setReviewerRequest,
  submitReview,
} from '$lib/services/backends/git/github/reviews';
import {
  fetchForkPullRequests,
  updateForkStatus,
} from '$lib/services/backends/git/github/workflow-fork';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import {
  checkPublishAllowed,
  toForkPullRequest,
} from '$lib/services/backends/git/shared/fork-requests';
import {
  getPullRequestPath,
  getRepositoryPath,
  isSameRepository,
} from '$lib/services/backends/git/shared/repository';
import {
  approvePullRequest,
  comparePathStates,
  createBranchGoneError,
  createRequestOpener,
  discardPullRequest,
  getParentDirs,
  handleExistingWorkflowBranch,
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
  skipsFileContents,
} from '$lib/services/backends/git/shared/workflow-reads';
import { readNumberedPages } from '$lib/services/utils/paging';
import { runConcurrently } from '$lib/services/utils/scheduling';
import { encodePathSegments } from '$lib/services/utils/url';
import { getAllStatusLabels, getStatusFromLabels } from '$lib/services/workflow/labels';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

/**
 * @import {
 * CommitOptions,
 * CommitResults,
 * FileChange,
 * WorkflowPullRequest,
 * WorkflowSaveOptions,
 * WorkflowChangedFile,
 * WorkflowMergeState,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Get the fields to read from a pull request node, as {@link toPullRequest} expects them.
 * @returns {string} Field selection on the `PullRequest` type.
 */
const getPullRequestFields = () => `
  id
  number
  title
  url
  body
  isDraft
  isCrossRepository
  baseRefName
  createdAt
  updatedAt
  headRefName
  headRefOid
  author {
    login
    avatarUrl
    ... on User {
      name
      email
      databaseId
    }
  }
  labels(first: ${MAX_ITEMS.labels}) {
    nodes {
      name
    }
  }
  files(first: ${MAX_ITEMS.files}) {
    nodes {
      path
      changeType
    }
  }
`;

/**
 * Build the selection to fetch the open pull requests to the configured branch that may come from
 * Open Authoring contributors. A contributor can’t label a pull request on the configured
 * repository, so these are matched by base branch rather than by label, and the ones from forks
 * picked out by {@link parseForkPullRequest}. The repository’s own pull requests share the item
 * cap, so a busy repository can crowd the oldest contributions out.
 * @returns {string} Field selection on the `Repository` type.
 */
const getForkPullRequestsSelection = () => `
  forkPullRequests: pullRequests(
    states: OPEN
    baseRefName: ${JSON.stringify(getBaseBranch(repository))}
    first: ${MAX_ITEMS.pullRequests}
    orderBy: { field: UPDATED_AT, direction: DESC }
  ) {
    nodes {
      ${getPullRequestFields()}
      maintainerCanModify
      headRepository {
        name
        owner {
          login
        }
      }
    }
  }
`;

/**
 * Build the query to fetch the open pull requests along with their labels and changed file paths.
 * The status labels are matched by the API rather than by {@link parsePullRequest}, so the item cap
 * applies to the CMS’s own pull requests instead of the repository’s most recently updated ones,
 * which could otherwise push the unpublished entries out of the result. The filter matches a pull
 * request carrying any of the labels, not all of them.
 * @param {object} [options] Options.
 * @param {boolean} [options.withForks] Whether to also fetch the pull requests to the configured
 * branch that may come from Open Authoring contributors.
 * @returns {string} GraphQL query.
 * @see https://docs.github.com/en/graphql/reference/objects#pullrequest
 */
const getFetchPullRequestsQuery = ({ withForks = false } = {}) => `
  query($owner: String!, $repo: String!) {
    repository(owner: $owner, name: $repo) {
      pullRequests(
        states: OPEN
        labels: ${JSON.stringify(getAllStatusLabels())}
        first: ${MAX_ITEMS.pullRequests}
        orderBy: { field: UPDATED_AT, direction: DESC }
      ) {
        nodes {
          ${getPullRequestFields()}
        }
      }
      ${withForks ? getForkPullRequestsSelection() : ''}
    }
  }
`;

/**
 * Convert a pull request node returned by the GraphQL API to a workflow pull request.
 * @param {Record<string, any>} node Pull request node.
 * @param {WorkflowStatus} status Status of the pull request.
 * @returns {WorkflowPullRequest} Pull request.
 */
const toPullRequest = (node, status) => ({
  number: node.number,
  nodeId: node.id,
  title: node.title,
  url: node.url,
  branch: node.headRefName,
  headSHA: node.headRefOid,
  status,
  createdDate: new Date(node.createdAt),
  updatedDate: new Date(node.updatedAt),
  author: parseAuthor(node.author),
  files: parseFileNodes(node.files?.nodes ?? []),
  description: node.body ?? '',
});

/**
 * Get the names of the labels on a pull request node returned by the GraphQL API.
 * @param {Record<string, any>} node Pull request node.
 * @returns {string[]} Label names.
 */
const getLabelNames = (node) => node.labels.nodes.map((/** @type {any} */ l) => l.name);

/**
 * Parse a pull request node returned by the GraphQL API.
 * @param {Record<string, any>} node Pull request node.
 * @returns {WorkflowPullRequest | undefined} Parsed pull request, or `undefined` if the pull
 * request is not managed by the CMS.
 */
export const parsePullRequest = (node) => {
  // A pull request from a fork belongs to an Open Authoring contributor. It’s left to
  // {@link parseForkPullRequest}, which treats it as untrusted: taken here because a maintainer
  // labelled it, it would pass for one of the CMS’s own, with a branch name that could be mistaken
  // for one in the configured repository, and could be published from the CMS
  if (node.isCrossRepository) {
    return undefined;
  }

  // A pull request to a branch other than the configured one isn’t the CMS’s either, whatever
  // label it carries: one whose base branch was changed on GitHub after the CMS opened it, or one
  // labelled by hand. Listing it would put a card on the board that moves the label on someone
  // else’s request, and publishes the entry by merging it into that other branch
  if (node.baseRefName !== getBaseBranch(repository)) {
    return undefined;
  }

  const status = getStatusFromLabels(getLabelNames(node));

  if (!status) {
    return undefined;
  }

  return toPullRequest(node, status);
};

/**
 * Parse a pull request node returned by {@link getForkPullRequestsSelection}, for a maintainer to
 * review. See {@link toForkPullRequest}.
 * @param {Record<string, any>} node Pull request node.
 * @returns {WorkflowPullRequest | undefined} Parsed pull request, or `undefined` if it isn’t one a
 * contributor opened from their fork for an entry.
 */
export const parseForkPullRequest = (node) => {
  const { owner, name: repo } = node.headRepository ?? {};

  // A pull request whose fork has been deleted has no branch left to read or push to
  if (
    !node.isCrossRepository ||
    node.baseRefName !== getBaseBranch(repository) ||
    !owner?.login ||
    !repo
  ) {
    return undefined;
  }

  return toForkPullRequest(
    {
      owner: owner.login,
      repo,
      headBranch: node.headRefName,
      editable: !!node.maintainerCanModify,
      draft: !!node.isDraft,
      labels: getLabelNames(node),
    },
    ({ status }) => toPullRequest(node, status),
  );
};

/**
 * Fetch all the open pull requests on the configured repository that carry a CMS status label,
 * along with the changed files. This is the regular flow, used by anyone who can write to the
 * repository; see {@link fetchForkPullRequests} for the Open Authoring one. With Open Authoring
 * turned on, the pull requests contributors have opened from their forks are listed as well, for
 * the maintainers to review.
 * @returns {Promise<WorkflowPullRequest[]>} Pull requests.
 */
const fetchLabelledPullRequests = async () => {
  const { repository: result } = /** @type {{ repository: Record<string, any> }} */ (
    await fetchGraphQL(getFetchPullRequestsQuery({ withForks: isOpenAuthoringConfigured() }))
  );

  const pullRequests = /** @type {WorkflowPullRequest[]} */ (
    [
      ...(result?.pullRequests?.nodes ?? []).map(parsePullRequest),
      ...(result?.forkPullRequests?.nodes ?? []).map(parseForkPullRequest),
    ].filter(Boolean)
  );

  // Only a pull request with a renamed file needs the heavier REST request, which is the sole
  // source of the path the file had before, or one with more files than GraphQL has listed
  await runConcurrently(
    pullRequests.filter(
      ({ files }) => files.length >= MAX_ITEMS.files || files.some(({ renamed }) => renamed),
    ),
    fetchPullRequestFileList,
  );

  if (!skipsFileContents()) {
    await fetchPullRequestFiles(pullRequests);
  }

  return pullRequests;
};

/**
 * Fetch all the unpublished entries the signed-in user has in progress.
 * @returns {Promise<WorkflowPullRequest[]>} Pull requests.
 */
export const fetchPullRequests = async () =>
  fetchOpenRequests({ fetchLabelled: fetchLabelledPullRequests, fetchFork: fetchForkPullRequests });

/**
 * Query to fetch what the `createRef` mutation needs: the node ID of the repository the branch is
 * created in, and the head of the configured branch to start it from. With Open Authoring those are
 * two different repositories — the contributor’s fork and the configured one — because a fork that
 * has drifted would otherwise pass its own commits on to everything branched from it. A fork shares
 * an object store with its parent, so a commit that only exists upstream can still be branched from
 * in the fork. Whether the fork has its own copy of the branch, and the name of its default branch,
 * are fetched as well, for when GitHub refuses that: see {@link createBranch}.
 */
const FETCH_BRANCH_BASE_QUERY = `
  query(
    $forkOwner: String!
    $forkRepo: String!
    $owner: String!
    $repo: String!
    $branch: String!
  ) {
    fork: repository(owner: $forkOwner, name: $forkRepo) {
      id
      ref(qualifiedName: $branch) {
        name
      }
      defaultBranchRef {
        name
      }
    }
    base: repository(owner: $owner, name: $repo) {
      ref(qualifiedName: $branch) {
        target {
          oid
        }
      }
    }
  }
`;

const CREATE_REF_MUTATION = `
  mutation($input: CreateRefInput!) {
    createRef(input: $input) {
      ref {
        name
      }
    }
  }
`;

/**
 * Build the query to fetch the open pull requests from a branch of the given name. Pull requests
 * from forks can use the same branch name, e.g. Open Authoring contributors editing the same entry,
 * so fetch as many as allowed, or theirs could crowd out the one from this repository.
 * @returns {string} GraphQL query.
 */
const getFetchOpenPullRequestsQuery = () => `
  query($owner: String!, $repo: String!, $branch: String!) {
    repository(owner: $owner, name: $repo) {
      pullRequests(headRefName: $branch, states: OPEN, first: ${MAX_ITEMS.pullRequests}) {
        nodes {
          number
          isCrossRepository
        }
      }
    }
  }
`;

/**
 * Fetch the open pull requests from the given branch of the configured repository, whichever
 * branch they go to. A pull request from a fork can have a head branch of the same name, but it
 * isn’t from this branch, so it’s left out.
 * @param {string} branch Branch name.
 * @returns {Promise<Record<string, any>[]>} Pull request nodes, with their `number`.
 */
const fetchOpenPullRequests = async (branch) => {
  const { owner, repo } = repository;

  const { repository: result } = /** @type {{ repository: Record<string, any> }} */ (
    await fetchGraphQL(getFetchOpenPullRequestsQuery(), { owner, repo, branch })
  );

  return /** @type {Record<string, any>[]} */ (result?.pullRequests?.nodes ?? []).filter(
    ({ isCrossRepository }) => !isCrossRepository,
  );
};

/**
 * Point the given branch at the given commit, dropping whatever it held.
 * @param {string} branch Branch name.
 * @param {string} sha Git object ID.
 * @see https://docs.github.com/en/rest/git/refs#update-a-reference
 */
const resetBranch = async (branch, sha) => {
  await fetchAPI(`${getRepositoryPath(repository)}/git/refs/heads/${encodePathSegments(branch)}`, {
    method: 'PATCH',
    body: { sha, force: true },
  });
};

/**
 * Get the message GitHub gave for a failed GraphQL request, which comes as the error’s cause.
 * @param {any} error Error thrown by `fetchGraphQL`.
 * @returns {string} Message, or an empty string if there is none.
 */
const getErrorMessage = (error) => error.cause?.message ?? '';

/**
 * Create a branch pointing at the given commit, without letting a failure propagate.
 * @param {string} repositoryId Node ID of the repository to create the branch in.
 * @param {string} branch Branch name.
 * @param {string} oid Git object ID.
 * @returns {Promise<any>} The error the mutation failed with, or `undefined` if it succeeded.
 */
const tryCreateRef = async (repositoryId, branch, oid) => {
  try {
    await fetchGraphQL(CREATE_REF_MUTATION, {
      input: { repositoryId, name: `refs/heads/${branch}`, oid },
    });

    return undefined;
  } catch (ex) {
    return ex;
  }
};

/**
 * Find the newest commit a branch of the Open Authoring fork has in common with the configured
 * branch, which is where the two diverged, or the fork branch’s head if it’s only behind.
 * @param {string} forkOwner Owner of the fork.
 * @param {string} forkBranch Branch in the fork.
 * @returns {Promise<string | undefined>} Git object ID, or `undefined` if it couldn’t be found.
 * @see https://docs.github.com/en/rest/commits/commits#compare-two-commits
 */
const fetchForkMergeBase = async (forkOwner, forkBranch) => {
  const branch = getBaseBranch(repository);
  const base = encodePathSegments(/** @type {string} */ (branch));
  // A comparison across repositories identifies the head branch by the fork’s owner
  const head = `${encodeURIComponent(forkOwner)}:${encodePathSegments(forkBranch)}`;

  try {
    const { merge_base_commit: mergeBase } = /** @type {Record<string, any>} */ (
      await fetchAPI(`${getRepositoryPath(repository)}/compare/${base}...${head}?per_page=1`)
    );

    return mergeBase?.sha;
  } catch {
    return undefined;
  }
};

/**
 * Create a new branch pointing at the head of the configured branch. If the branch already exists,
 * which happens when an earlier pull request for the same entry left it behind, the error is
 * ignored. The GraphQL API is used rather than the REST one, because a failed mutation still
 * responds with HTTP 200, so the expected “already exists” case doesn’t show up in the browser
 * console as a failed request.
 * @param {string} branch Branch name.
 * @returns {Promise<{ headOid?: string }>} Git object ID the branch points at, which is missing if
 * the branch already existed in an Open Authoring fork and was kept as it was, in which case its
 * head is unknown and has to be looked up.
 * @throws {Error} When the branch exists and a pull request is open from it.
 * @see https://docs.github.com/en/graphql/reference/mutations#createref
 */
export const createBranch = async (branch) => {
  const { repo } = repository;
  // With Open Authoring the branch is created in the contributor’s fork, but starts from the head
  // of the configured repository rather than the fork’s own copy of it, so a fork that has fallen
  // behind or gained commits of its own doesn’t pass them on to the pull request, unless GitHub
  // refuses that, as explained below
  const { owner: forkOwner, repo: forkRepo } = getWorkflowRepository();

  const { fork, base } = /** @type {Record<string, any>} */ (
    await fetchGraphQL(FETCH_BRANCH_BASE_QUERY, { forkOwner, forkRepo })
  );

  if (!fork) {
    throw createLocalizedError('Failed to create the branch.', 'repository_not_found', {
      repo: forkRepo,
    });
  }

  if (!base) {
    throw createLocalizedError('Failed to create the branch.', 'repository_not_found', { repo });
  }

  if (!base.ref) {
    throw createLocalizedError('Failed to create the branch.', 'branch_not_found', {
      repo,
      branch: getBaseBranch(repository),
    });
  }

  let sha = base.ref.target.oid;
  let error = await tryCreateRef(fork.id, branch, sha);

  // An OAuth token without the `workflow` scope can’t bring changes to GitHub Actions workflow
  // files into a repository, which a branch starting upstream does when a fork that has fallen
  // behind lacks the latest ones. GitHub then refuses the mutation for lack of permission, and the
  // sync on sign-in has been refused for the same reason. The branch starts instead from where the
  // fork’s own copy of the configured branch meets it, which the fork already has, so the pull
  // request holds nothing but the entry. A fork has no copy of a branch created upstream after it
  // was made, e.g. for a deploy preview, nor of any but the default branch if it was made with that
  // alone, so its default branch stands in then
  if (error && openAuthoring.current && /permission/i.test(getErrorMessage(error))) {
    const forkBranch = fork.ref?.name ?? fork.defaultBranchRef?.name;
    const mergeBase = forkBranch ? await fetchForkMergeBase(forkOwner, forkBranch) : undefined;

    if (mergeBase && mergeBase !== sha) {
      sha = mergeBase;
      error = await tryCreateRef(fork.id, branch, sha);
    }
  }

  if (error) {
    const message = getErrorMessage(error);

    // “A ref named ... already exists in the repository.” Anything else is a real failure
    if (!message.includes('already exists')) {
      throw new Error('Failed to create the branch.', {
        cause: new Error(message || error.message),
      });
    }

    // The branch is left over from an earlier pull request, or a draft with Open Authoring. A
    // branch that starts over is reset to the head of the configured branch, the same as a freshly
    // created one, rather than deleted and created again
    return handleExistingWorkflowBranch({
      /**
       * Look up a pull request open from the branch.
       * @returns {Promise<string | undefined>} Its reference, or `undefined` if there is none.
       */
      findOpenPullRequest: async () => {
        const [openPullRequest] = await fetchOpenPullRequests(branch);

        return openPullRequest ? `#${openPullRequest.number}` : undefined;
      },
      inUseMessage: 'The workflow branch is in use by another pull request.',
      /**
       * Keep the branch as it is. Its head is unknown, and has to be looked up.
       * @returns {{ headOid?: string }} Nothing known about the branch.
       */
      keepBranch: () => ({}),
      /**
       * Reset the branch to the head of the configured branch.
       * @returns {Promise<{ headOid?: string }>} Commit the branch now points at.
       */
      startOver: async () => {
        await resetBranch(branch, sha);

        return { headOid: sha };
      },
    });
  }

  return { headOid: sha };
};

/**
 * Update the pull request’s status label and draft state. A pull request in the `draft` status is
 * kept as a GitHub draft pull request, so it cannot be merged accidentally.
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
export const approve = (pullRequest, body) =>
  approvePullRequest(repository, pullRequest, 'APPROVE', body);

/**
 * Message a review is dismissed with when the entry is moved back from the ready stage.
 */
const WITHDRAWAL_MESSAGE = 'The entry is no longer ready to publish.';
/**
 * Number of reviews to fetch per page, the most the REST API allows.
 */
const REVIEWS_PER_PAGE = 100;
/**
 * Most pages of reviews to fetch, as a guard against a server that ignores the `page` parameter.
 */
const MAX_REVIEW_PAGES = 10;

/**
 * Fetch the reviews of a pull request, up to {@link MAX_REVIEW_PAGES} pages. They’re listed oldest
 * first, so the signed-in user’s latest approval is on the last page of a pull request with many
 * reviews.
 * @param {string} path Path of the pull request’s reviews.
 * @returns {Promise<Record<string, any>[]>} Reviews.
 * @see https://docs.github.com/en/rest/pulls/reviews#list-reviews-for-a-pull-request
 */
const fetchReviews = async (path) =>
  (
    await readNumberedPages(
      async (page) =>
        /** @type {Record<string, any>[]} */ (
          await fetchAPI(`${path}?per_page=${REVIEWS_PER_PAGE}&page=${page}`)
        ),
      { pageSize: REVIEWS_PER_PAGE, maxPages: MAX_REVIEW_PAGES, delay: 0 },
    )
  ).results;

/**
 * Withdraw the signed-in user’s approval of the pull request. A submitted review can’t be deleted
 * on GitHub, so it’s dismissed instead, which a branch protection rule may restrict to some users.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<void>}
 * @see https://docs.github.com/en/rest/pulls/reviews#dismiss-a-review-for-a-pull-request
 */
export const withdrawApproval = (pullRequest) =>
  withdrawOwnApprovals(repository, pullRequest, {
    listReviews: fetchReviews,
    /**
     * Dismiss a review.
     * @param {string} path Review path.
     * @returns {Promise<unknown>} Response.
     */
    withdrawReview: (path) =>
      fetchAPI(`${path}/dismissals`, {
        method: 'PUT',
        body: { message: WITHDRAWAL_MESSAGE, event: 'DISMISS' },
      }),
  });

/**
 * Commit the given changes on a workflow branch that no pull request is known for, creating the
 * branch from the configured one first.
 * @param {FileChange[]} changes Changes to be committed.
 * @param {CommitOptions} options Commit options, with the workflow branch.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {Error} When the branch exists and a pull request is open from it.
 */
const commitToNewBranch = async (changes, options) => {
  const { headOid } = await createBranch(/** @type {string} */ (options.branch));

  return commitChanges(changes, { ...options, headOid });
};

/**
 * Commit the given changes onto the branch of an existing pull request, on top of the commit the
 * entry was loaded or saved at, which the conflict check has just compared with the branch, rather
 * than whatever the branch points at by the time the commit is made. A commit pushed in between
 * makes GitHub refuse the save, instead of being taken along unseen and vouched for by the head
 * recorded afterwards.
 * @param {FileChange[]} changes Changes to be committed.
 * @param {CommitOptions} options Commit options, with the workflow branch.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {Error} When the pull request comes from a fork whose contributor doesn’t let maintainers
 * push to it, or the commit fails.
 */
const commitToExistingBranch = async (changes, options, pullRequest) => {
  const { branch = '' } = options;

  try {
    return await commitChanges(changes, { ...options, headOid: pullRequest.headSHA });
  } catch (ex) {
    // The branch can have gone, which GitHub reports as a ref it can’t resolve. A lookup that
    // fails says nothing about the branch, so GitHub’s error is passed on then
    const branchGone = await fetchBranchHead(branch).then(
      (head) => head === undefined,
      () => false,
    );

    if (branchGone) {
      const { branch: name, ...headRepository } = getBranchRepository(branch);

      throw createBranchGoneError(name, headRepository);
    }

    throw ex;
  }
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
 * Maximum number of files the comparison API lists. A comparison that reaches it may have left
 * some out, so it can’t vouch for the whole pull request.
 * @see https://docs.github.com/en/rest/commits/commits#compare-two-commits
 */
const MAX_COMPARE_FILES = 300;

/**
 * Map of the file statuses the REST API reports to {@link WorkflowChangedFile} ones. A copy adds a
 * file, and `changed` is a change of mode, which modifies it.
 * @type {Record<string, WorkflowChangedFile['status']>}
 */
const REST_FILE_STATUSES = {
  added: 'added',
  copied: 'added',
  removed: 'removed',
  renamed: 'renamed',
};

/**
 * Get the full ref of the configured branch, for the checks made before a pull request is merged. A
 * bare name could stand for a tag as well, which Git takes over a branch of the same name. Anyone
 * who can push a tag could then have the pull request compared with a commit of their choice.
 * @returns {string} Ref, e.g. `refs/heads/main`.
 */
const getBaseRef = () => `refs/heads/${getBaseBranch(repository)}`;

/**
 * Fetch the tree entries of the folders holding the given files at the given branch or commit.
 * Unlike looking each file up as an object, this also finds submodules, and tells each entry’s
 * mode.
 * @param {object} args Arguments.
 * @param {string} args.ref Full ref of the branch, or Git object ID of the commit.
 * @param {string[]} args.paths File paths.
 * @returns {Promise<Map<string, { mode: string, oid: string }>>} Map of path to its tree entry,
 * with the mode as an octal string, for every entry of those folders. A file that isn’t there has
 * none.
 * @see https://docs.github.com/en/graphql/reference/objects#treeentry
 */
const fetchTreeEntries = async ({ ref, paths }) => {
  const dirs = getParentDirs(paths);

  const trees = await fetchAliasedBatch({
    items: dirs,
    alias: 'tree',
    /**
     * Build the field selection for a folder at the branch or commit.
     * @param {string} dir Folder path, or an empty string for the root.
     * @returns {string} Field selection.
     */
    getFragment: (dir) => `
      object(expression: ${JSON.stringify(`${ref}:${dir}`)}) {
        ... on Tree {
          entries {
            name
            mode
            oid
          }
        }
      }
    `,
    chunkSize: 50,
  });

  return new Map(
    dirs.flatMap((dir, index) =>
      (trees[index]?.entries ?? []).map((/** @type {any} */ { name, mode, oid }) => [
        dir ? `${dir}/${name}` : name,
        { mode: Number(mode).toString(8), oid },
      ]),
    ),
  );
};

/**
 * Fetch the Git file modes of the given files at the given commit, which tell a regular file from
 * a symbolic link or a submodule. The comparison API leaves the mode out, so the trees holding the
 * files are read instead.
 * @param {object} args Arguments.
 * @param {string} args.headSHA Git object ID of the commit.
 * @param {string[]} args.paths File paths.
 * @returns {Promise<Map<string, string>>} Map of file path to its mode as an octal string.
 */
const fetchFileModes = async ({ headSHA, paths }) => {
  const entries = await fetchTreeEntries({ ref: headSHA, paths });

  return new Map([...entries].map(([path, { mode }]) => [path, mode]));
};

/**
 * Read the pull request afresh right before it’s merged. The files are listed by comparing the
 * configured branch with the very commit the pull request points at, rather than read off the pull
 * request, so they describe exactly what a merge pinned to that commit would bring in, even if the
 * branch moves on meanwhile.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<WorkflowMergeState>} State.
 * @see https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request
 * @see https://docs.github.com/en/rest/commits/commits#compare-two-commits
 */
export const fetchMergeState = async (pullRequest) => {
  const branch = getBaseBranch(repository);

  const { head, base } = /** @type {Record<string, any>} */ (
    await fetchAPI(getPullRequestPath(repository, pullRequest.number))
  );

  const headSHA = /** @type {string | undefined} */ (head?.sha);

  const onConfiguredBranches =
    base?.ref === branch &&
    isSameRepository(base?.repo?.full_name, repository) &&
    isSameRepository(head?.repo?.full_name, repository);

  return resolveMergeState({
    pullRequest,
    headSHA,
    onConfiguredBranches,
    /**
     * List the files the head commit changes from the configured branch.
     * @param {string} sha Head commit.
     * @returns {Promise<Pick<WorkflowMergeState, 'files' | 'complete' | 'mergeBaseSHA'>>} Files,
     * whether the comparison listed them all, and the commit they’re compared with.
     */
    listChangedFiles: async (sha) => {
      const baseRef = encodePathSegments(getBaseRef());

      const { files = [], merge_base_commit: mergeBase } =
        /** @type {{ files?: Record<string, any>[], merge_base_commit?: { sha: string } }} */ (
          await fetchAPI(`${getRepositoryPath(repository)}/compare/${baseRef}...${sha}`)
        );

      return {
        files: await toChangedFilesWithModes(files, {
          statusMap: REST_FILE_STATUSES,
          headSHA: sha,
          fetchFileModes,
        }),
        complete: files.length < MAX_COMPARE_FILES,
        mergeBaseSHA: mergeBase?.sha,
      };
    },
  });
};

/**
 * Find which of the given files are the same at the given commit as on the configured branch, by
 * comparing both the mode and the Git object ID of their tree entries, so that a submodule, or a
 * file turned into a symbolic link with the same blob, isn’t missed. Also find those missing from
 * both.
 * @param {object} args Arguments.
 * @param {string} args.headSHA Git object ID of the commit.
 * @param {string[]} args.paths File paths.
 * @returns {Promise<{ identical: string[], missing: string[] }>} See {@link comparePathStates}.
 * @see https://docs.github.com/en/graphql/reference/objects#treeentry
 */
export const fetchUnchangedPaths = async ({ headSHA, paths }) => {
  const [base, head] = await Promise.all(
    [getBaseRef(), headSHA].map(async (ref) => {
      const entries = await fetchTreeEntries({ ref, paths });

      return new Map([...entries].map(([path, { mode, oid }]) => [path, `${mode} ${oid}`]));
    }),
  );

  return comparePathStates(paths, base, head);
};

/**
 * Merge the pull request and delete the workflow branch. The merge is pinned to the commit the
 * entry was loaded or saved at, so a commit pushed to the branch since — after the entry has been
 * reviewed — makes GitHub refuse the merge rather than take it along unseen. Branch protection or a
 * ruleset can require status checks to pass before a pull request is merged, and GitHub refuses an
 * immediate merge while they’re running, which is likely right after the entry is saved. In that
 * case, the pull request is set to auto-merge instead, and GitHub merges it once the checks have
 * passed, unless a commit is pushed meanwhile, which has the auto-merge cancelled. Scheduling the
 * merge is not the same as making it: a check can still fail, so this resolves only once the merge
 * has landed. GitHub also refuses the merge while it’s still working out whether the pull request
 * can be merged, which it does in the background after a push, so the pull request is read again
 * until that settles, and merged or set to auto-merge then. See {@link mergeRefusedPullRequest} for
 * that part.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @see https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request
 * @see https://docs.github.com/en/graphql/reference/mutations#enablepullrequestautomerge
 * @see https://github.com/sveltia/sveltia-cms/issues/1094
 */
export const publish = async (pullRequest) => {
  checkPublishAllowed();

  const { number, title, headSHA } = pullRequest;
  const squash = isSquashMergeEnabled();

  /**
   * Merge the pull request right away, pinned to the commit on record.
   * @returns {Promise<any>} Response.
   */
  const merge = () =>
    fetchAPI(`${getPullRequestPath(repository, number)}/merge`, {
      method: 'PUT',
      body: { merge_method: squash ? 'squash' : 'merge', commit_title: title, sha: headSHA },
    });

  try {
    await merge();
  } catch (/** @type {any} */ ex) {
    // GitHub answers `405 Method Not Allowed` whenever the pull request can’t be merged, whatever
    // the reason, so the pull request is read to tell them apart
    if (ex.cause?.status !== 405) {
      throw ex;
    }

    await mergeRefusedPullRequest({ pullRequest, squash, merge, refusal: ex });
  }

  await deleteBranch(pullRequest.branch);
};

/**
 * Close the pull request without merging it, and delete the workflow branch. A contributor’s
 * branch is left in their fork, where they can still use it, as the maintainer can only close the
 * pull request from it.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<void>}
 */
export const discard = (pullRequest) =>
  discardPullRequest(repository, pullRequest, { deleteBranch });

/**
 * Open the pull request of a change set.
 */
export const openRequest = createRequestOpener(createPullRequest);

/**
 * GitHub’s Editorial Workflow implementation.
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
