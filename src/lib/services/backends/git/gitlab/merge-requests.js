import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchBlobs, fetchTruncatedBlobs } from '$lib/services/backends/git/gitlab/blobs';
import {
  getBranchRepository,
  getWorkflowRepository,
  isOpenAuthoringConfigured,
  projectIds,
} from '$lib/services/backends/git/gitlab/fork';
import {
  fetchProjectBranchHead,
  getBranchPath,
  getProjectId,
  repository,
} from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { toForkPullRequest } from '$lib/services/backends/git/shared/fork-requests';
import {
  createDraftTitleCodec,
  toCommitAuthor,
} from '$lib/services/backends/git/shared/pull-request-helpers';
import { getBranchRef } from '$lib/services/backends/git/shared/repository';
import { deleteRemoteBranch, fetchAllListPages } from '$lib/services/backends/git/shared/workflow';
import {
  MAX_REVIEW_AGE,
  openReadCache,
  skipsFileContents,
  skipsFiles,
} from '$lib/services/backends/git/shared/workflow-reads';
import { splitIntoChunks } from '$lib/services/utils/array';
import { runConcurrently } from '$lib/services/utils/scheduling';
import {
  getAllStatusLabels,
  getStatusFromLabels,
  getStatusLabel,
} from '$lib/services/workflow/labels';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

/**
 * @import {
 * CommitAuthor,
 * WorkflowFile,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Get the REST API path of the given merge request on the configured project, which is where a
 * merge request opened from a fork lives as well.
 * @param {number | undefined} number Merge request `iid`.
 * @returns {string} Path.
 */
export const getMergeRequestPath = (number) =>
  `/projects/${getProjectId()}/merge_requests/${number}`;

/**
 * Maximum numbers of items to retrieve from the REST API: open merge requests, changed files per
 * merge request, Open Authoring branches in the contributor’s fork, and the contributor’s own merge
 * requests those branches are matched against. Editorial Workflow is not meant to hold a huge
 * backlog, so a single page is enough in practice.
 */
export const MAX_ITEMS = {
  mergeRequests: 100,
  files: 100,
  branches: 100,
  authoredMergeRequests: 100,
};

/**
 * Regular expression matching the draft indicators GitLab accepts at the beginning of a merge
 * request title. GitLab has no dedicated API field to toggle the draft state; the read-only `draft`
 * property is derived from the title instead. Only these three count: GitLab no longer reads `WIP`
 * as one, and a title like `WIP notes` or `Draft notes` is an ordinary title, which is kept as it
 * is, as it goes back to GitLab with a status change and into the merge commit message.
 * @see https://docs.gitlab.com/user/project/merge_requests/drafts/
 */
const DRAFT_TITLE_REGEX = /^\s*(?:\[draft\]|\(draft\)|draft:)\s*/i;

/**
 * Helpers to remove the draft indicators from a merge request title, and to add the `Draft:` prefix
 * to the title of a draft. GitLab tolerates combinations such as `Draft: [Draft] Title`, which are
 * all removed.
 */
export const draftTitle = createDraftTitleCodec({ regex: DRAFT_TITLE_REGEX, prefix: 'Draft: ' });

/**
 * Get whether the signed-in user can merge the given merge request. A single merge request, like
 * the one returned when it’s created, comes with the answer, while a list doesn’t.
 * @param {Record<string, any>} item Merge request returned by the REST API.
 * @returns {boolean | undefined} Result, or `undefined` if the merge request doesn’t tell.
 * @see https://docs.gitlab.com/api/merge_requests/#get-single-mr
 */
const getCanMerge = (item) =>
  typeof item.user?.can_merge === 'boolean' ? item.user.can_merge : undefined;

/**
 * Parse the user who opened a merge request, as the REST API returns it, which leaves out the email
 * address.
 * @param {Record<string, any> | undefined} user User object.
 * @returns {CommitAuthor | undefined} Author, or `undefined` if the user is unknown.
 */
export const parseAuthor = (user) =>
  toCommitAuthor({ login: user?.username, name: user?.name, id: user?.id });

/**
 * Convert a merge request returned by the REST API to a workflow pull request.
 * @param {Record<string, any>} item Merge request.
 * @param {WorkflowStatus} status Status of the merge request.
 * @returns {WorkflowPullRequest} Merge request.
 */
export const toMergeRequest = (item, status) => ({
  number: item.iid,
  nodeId: String(item.id),
  title: draftTitle.strip(item.title),
  url: item.web_url,
  branch: item.source_branch,
  headSHA: item.sha,
  status,
  createdDate: new Date(item.created_at),
  updatedDate: new Date(item.updated_at),
  author: parseAuthor(item.author),
  files: [],
  canMerge: getCanMerge(item),
  description: item.description ?? '',
});

/**
 * Parse a merge request returned by the REST API.
 * @param {Record<string, any>} item Merge request.
 * @returns {WorkflowPullRequest | undefined} Parsed merge request, or `undefined` if the merge
 * request is not managed by the CMS.
 */
export const parseMergeRequest = (item) => {
  // A merge request from a fork has its source branch in the fork, while the branch is read,
  // merged and deleted on the configured project, where a branch of the same name would be someone
  // else’s. Skip it, like GitHub’s cross-repository pull requests
  if (item.source_project_id !== item.target_project_id) {
    return undefined;
  }

  // A merge request to a branch other than the configured one isn’t the CMS’s either, whatever
  // label it carries: one whose target branch was changed on GitLab after the CMS opened it, or one
  // labelled by hand. Listing it would put a card on the board that moves the label on someone
  // else’s request, and publishes the entry by merging it into that other branch
  if (item.target_branch !== getBaseBranch(repository)) {
    return undefined;
  }

  const status = getStatusFromLabels(item.labels ?? []);

  if (!status) {
    return undefined;
  }

  return toMergeRequest(item, status);
};

/**
 * Convert a diff entry returned by the merge request or comparison endpoints into a
 * {@link WorkflowFile}. The content is filled in later by {@link fetchMergeRequestFileContents}.
 * @param {Record<string, any>} diff Diff entry.
 * @returns {WorkflowFile} Parsed file.
 */
export const parseDiff = (diff) => ({
  path: diff.deleted_file ? diff.old_path : diff.new_path,
  sha: '',
  size: 0,
  deleted: !!diff.deleted_file,
  previousPath: diff.renamed_file ? diff.old_path : undefined,
});

/**
 * Fetch the commit the given workflow branch points at. Two editors working on the same entry
 * share its branch, so this is how a save finds out that someone else has committed to it since
 * the draft was opened. The branch is looked up in the project it lives in, which is the
 * contributor’s fork with Open Authoring, or when a maintainer edits a contributor’s merge request.
 * @param {string} branch Branch name.
 * @returns {Promise<string | undefined>} Git object ID, or `undefined` if the branch is gone,
 * which is what a merged or closed merge request leaves behind.
 * @see https://docs.gitlab.com/api/branches/#get-single-repository-branch
 */
export const fetchBranchHead = (branch) => {
  const { branch: name, ...repoPath } = getBranchRepository(branch);

  return fetchProjectBranchHead(name, repoPath);
};

/**
 * Fetch the list of files changed in the given merge request. GitLab refreshes a merge request in
 * the background after a push to its branch, so for a while its head commit and its diff can trail
 * the branch, e.g. right after a save. The branch head is read along with it, and while the merge
 * request trails, the files are listed by comparing the configured branch with the branch head
 * instead, which reflects the push right away. The branch head becomes the head on record either
 * way: the contents are read at it, and a save checks the branch against it.
 * The diffs listed while the branch is at the merge request’s head are reused while that commit and
 * the target branch stay the same, for {@link MAX_REVIEW_AGE} at most: GitLab stores them along
 * with the merge request, and only replaces them without a new commit when the branches change, or
 * when the target branch is force-pushed or takes in some of the commits. The branch head is read
 * each time.
 * @param {WorkflowPullRequest} mergeRequest Merge request to complete.
 * @see https://docs.gitlab.com/api/merge_requests/#list-merge-request-diffs
 * @see https://docs.gitlab.com/api/repositories/#compare-branches-tags-or-commits
 */
export const fetchMergeRequestFileList = async (mergeRequest) => {
  const { number, branch, headSHA } = mergeRequest;
  const projectPath = `/projects/${getProjectId()}`;
  const cache = openReadCache();
  const key = headSHA && `${headSHA} ${getBaseBranch(repository)}`;
  const id = /** @type {number} */ (number);
  const cached = cache.restoreFileList(id, key, MAX_REVIEW_AGE);

  const [branchHead, diffs] = await Promise.all([
    fetchBranchHead(branch),
    cached
      ? undefined
      : fetchAllListPages(
          `${getMergeRequestPath(number)}/diffs?per_page=${MAX_ITEMS.files}`,
          MAX_ITEMS.files,
        ),
  ]);

  // A branch that’s gone leaves nothing to compare, so the merge request is all there is to go by.
  // So does a contributor’s branch in their fork: a commit it has gained since the merge request
  // was refreshed is only in the fork, which the comparison on the configured project can’t reach
  if (!branchHead || branchHead === headSHA || mergeRequest.fork) {
    mergeRequest.files = cached ?? /** @type {Record<string, any>[]} */ (diffs).map(parseDiff);

    // A list that may describe another commit is read again, and so is an empty one, which is what
    // a merge request shows while GitLab is still working out its diffs
    if (!cached && branchHead === headSHA && mergeRequest.files.length) {
      cache.rememberFileList(id, key, mergeRequest.files);
    }

    return;
  }

  const { diffs: comparedDiffs = [] } = /** @type {{ diffs?: Record<string, any>[] }} */ (
    await fetchAPI(
      `${projectPath}/repository/compare` +
        `?from=${encodeURIComponent(getBranchRef(getBaseBranch(repository)))}` +
        `&to=${encodeURIComponent(branchHead)}&straight=false`,
    )
  );

  Object.assign(mergeRequest, { headSHA: branchHead, files: comparedDiffs.map(parseDiff) });
};

const FETCH_BLOBS_QUERY = `
  query($fullPath: ID!, $branch: String!, $paths: [String!]!) {
    project(fullPath: $fullPath) {
      repository {
        blobs(ref: $branch, paths: $paths) {
          nodes {
            path
            oid
            size
            rawTextBlob
          }
        }
      }
    }
  }
`;

const FETCH_MERGE_PERMISSIONS_QUERY = `
  query($fullPath: ID!, $iids: [String!]) {
    project(fullPath: $fullPath) {
      mergeRequests(iids: $iids, first: 100) {
        nodes {
          iid
          userPermissions {
            canMerge
          }
        }
      }
    }
  }
`;

/**
 * Find out whether the signed-in user can merge each of the given merge requests, and set their
 * `canMerge` property in place. A protected branch may let a Developer push to the workflow
 * branches, but not merge into the configured branch. The merge request list doesn’t tell, so the
 * permissions are asked for all at once. A failed request leaves them unknown, as GitLab still
 * refuses a merge the user isn’t allowed to make.
 * @param {WorkflowPullRequest[]} mergeRequests Merge requests to complete.
 * @see https://docs.gitlab.com/api/graphql/reference/#mergerequestpermissions
 */
const fetchMergePermissions = async (mergeRequests) => {
  /** @type {Map<string, WorkflowPullRequest>} */
  const iidMap = new Map(mergeRequests.map((mr) => [String(mr.number), mr]));
  // The query returns up to 100 merge requests at a time
  const chunks = splitIntoChunks([...iidMap.keys()], MAX_ITEMS.mergeRequests);

  await runConcurrently(chunks, async (chunk) => {
    try {
      const result =
        /** @type {{ project?: { mergeRequests?: { nodes: Record<string, any>[] } } }} */ (
          await fetchGraphQL(FETCH_MERGE_PERMISSIONS_QUERY, { iids: chunk })
        );

      result.project?.mergeRequests?.nodes.forEach(({ iid, userPermissions }) => {
        const mergeRequest = iidMap.get(String(iid));

        if (mergeRequest && typeof userPermissions?.canMerge === 'boolean') {
          mergeRequest.canMerge = userPermissions.canMerge;
        }
      });
    } catch {
      // Keep the permissions unknown, as said above
    }
  });
};

/**
 * Fetch the content of the files changed in the given merge request, and populate the
 * {@link WorkflowFile} objects in place. Binary files, such as images, have no `rawTextBlob`, so
 * only their blob metadata is stored.
 * @param {WorkflowPullRequest} mergeRequest Merge request to complete.
 * @see https://docs.gitlab.com/api/graphql/reference/#repositoryblob
 */
export const fetchMergeRequestFileContents = async (mergeRequest) => {
  const cache = openReadCache();

  // A file read at the same commit before isn’t read again
  const files = mergeRequest.files.filter(
    (file) => !file.deleted && !cache.restoreFile(mergeRequest, file),
  );

  if (!files.length) {
    return;
  }

  // A workflow branch lives in the contributor’s fork with Open Authoring, so that’s where the
  // blobs have to be read from
  const workflowRepository = getWorkflowRepository();
  const { owner, repo } = workflowRepository;
  // Read at the head commit rather than the branch, so the content shown is that of the commit a
  // publish is pinned to, even if the branch moves on while the board loads
  const ref = mergeRequest.headSHA ?? mergeRequest.branch;

  // The blobs are fetched in batches, which are split further if the total size of a batch exceeds
  // the API’s limit. An asset committed to a workflow branch is easily large enough to hit it on
  // its own. @see https://docs.gitlab.com/api/graphql/#data-limits
  const blobs = await fetchBlobs(
    files.map(({ path }) => path),
    FETCH_BLOBS_QUERY,
    { fullPath: `${owner}/${repo}`, branch: ref },
  );

  // The API also caps the data of each blob, and keeping a text cut short would commit the
  // shortened file the next time the entry is saved, so read any such blob again in full
  await fetchTruncatedBlobs(blobs, { ref, projectId: getProjectId(workflowRepository) });

  files.forEach((file) => {
    const blob = Object.hasOwn(blobs, file.path) ? blobs[file.path] : undefined;

    if (blob) {
      Object.assign(file, {
        sha: blob.oid,
        size: Number(blob.size) || 0,
        text: blob.rawTextBlob ?? undefined,
      });
    } else {
      // The file may have been removed from the branch in the meantime
      file.deleted = true;
    }

    cache.rememberFile(mergeRequest, file);
  });
};

/**
 * Parse a merge request a contributor opened from their fork, for a maintainer to review. See
 * `toForkPullRequest` in `$lib/services/backends/git/shared/fork-requests`.
 * @param {Record<string, any>} item Merge request returned by the REST API.
 * @param {{ fullPath?: string, allowCollaboration?: boolean } | undefined} source Path of the fork,
 * e.g. `alice/website` or `acme/docs/website`, and whether the contributor lets the maintainers
 * push to its branch, as the GraphQL API reports them. The REST API gives neither.
 * @returns {WorkflowPullRequest | undefined} Parsed merge request, or `undefined` if it isn’t one a
 * contributor opened from their fork for an entry.
 */
export const parseForkMergeRequest = (item, source) => {
  const fullPath = source?.fullPath ?? '';
  const slash = fullPath.lastIndexOf('/');

  // A merge request whose fork has been deleted has no branch left to read or push to
  if (
    item.source_project_id === item.target_project_id ||
    item.target_branch !== getBaseBranch(repository) ||
    slash < 1
  ) {
    return undefined;
  }

  return toForkPullRequest(
    {
      owner: fullPath.slice(0, slash),
      repo: fullPath.slice(slash + 1),
      headBranch: item.source_branch,
      editable: !!source?.allowCollaboration,
      draft: !!item.draft,
      labels: item.labels ?? [],
    },
    ({ status }) => toMergeRequest(item, status),
  );
};

const FETCH_FORK_SOURCES_QUERY = `
  query($fullPath: ID!, $iids: [String!]) {
    project(fullPath: $fullPath) {
      mergeRequests(iids: $iids, first: 100) {
        nodes {
          iid
          allowCollaboration
          sourceProject {
            fullPath
          }
        }
      }
    }
  }
`;

/**
 * Fetch the open merge requests to the configured branch that contributors have opened from their
 * forks with Open Authoring, for the maintainers to review. A contributor can’t label a merge
 * request on the configured project, so these are matched by target branch rather than by label,
 * and the ones from forks picked out by {@link parseForkMergeRequest}. The project’s own merge
 * requests share the item cap, so a busy project can crowd the oldest contributions out.
 * @returns {Promise<WorkflowPullRequest[]>} Merge requests.
 * @see https://docs.gitlab.com/api/merge_requests/#list-project-merge-requests
 * @see https://docs.gitlab.com/api/graphql/reference/#mergerequest
 */
const fetchForkMergeRequests = async () => {
  const items = /** @type {Record<string, any>[]} */ (
    await fetchAPI(
      `/projects/${getProjectId()}/merge_requests` +
        `?state=opened&order_by=updated_at&per_page=${MAX_ITEMS.mergeRequests}` +
        `&target_branch=${encodeURIComponent(/** @type {string} */ (getBaseBranch(repository)))}`,
    )
  ).filter((item) => item.source_project_id !== item.target_project_id);

  if (!items.length) {
    return [];
  }

  const result = /** @type {{ project?: { mergeRequests?: { nodes: Record<string, any>[] } } }} */ (
    await fetchGraphQL(FETCH_FORK_SOURCES_QUERY, { iids: items.map(({ iid }) => String(iid)) })
  );

  const sources = new Map(
    (result.project?.mergeRequests?.nodes ?? []).map(
      ({ iid, allowCollaboration, sourceProject }) => [
        String(iid),
        { fullPath: sourceProject?.fullPath, allowCollaboration },
      ],
    ),
  );

  return /** @type {WorkflowPullRequest[]} */ (
    items.map((item) => parseForkMergeRequest(item, sources.get(String(item.iid)))).filter(Boolean)
  );
};

/**
 * Fetch all the open merge requests managed by the CMS, along with the changed files.
 * @returns {Promise<WorkflowPullRequest[]>} Merge requests.
 * @see https://docs.gitlab.com/api/merge_requests/#list-project-merge-requests
 */
export const fetchPullRequests = async () => {
  /** @type {Map<number, WorkflowPullRequest>} */
  const found = new Map();

  // The status labels are matched by the API rather than by {@link parseMergeRequest}, so the item
  // cap applies to the CMS’s own merge requests instead of the project’s most recently updated
  // ones, which could otherwise push the unpublished entries out of the result. Unlike GitHub’s,
  // GitLab’s label filter matches a merge request carrying all of the given labels, so each label
  // needs its own request and the results are merged here
  const [forkMergeRequests] = await Promise.all([
    // With Open Authoring turned on, the merge requests contributors have opened from their forks
    // are listed as well, for the maintainers to review
    isOpenAuthoringConfigured() ? fetchForkMergeRequests() : [],
    runConcurrently(getAllStatusLabels(), async (label) => {
      const items = /** @type {Record<string, any>[]} */ (
        await fetchAPI(
          `/projects/${getProjectId()}/merge_requests` +
            `?state=opened&order_by=updated_at&per_page=${MAX_ITEMS.mergeRequests}` +
            `&labels=${encodeURIComponent(label)}`,
        )
      );

      items.forEach((item) => {
        const mergeRequest = parseMergeRequest(item);

        // A merge request can carry status labels with more than one prefix, so it can show up in
        // several of these requests
        if (mergeRequest) {
          found.set(item.iid, mergeRequest);
        }
      });
    }),
  ]);

  forkMergeRequests.forEach((mergeRequest) => {
    found.set(/** @type {number} */ (mergeRequest.number), mergeRequest);
  });

  const mergeRequests = [...found.values()].sort(
    (a, b) => b.updatedDate.getTime() - a.updatedDate.getTime(),
  );

  await Promise.all([
    // A contributor’s merge request is never merged from the CMS, so its permissions don’t matter
    fetchMergePermissions(mergeRequests.filter(({ fork }) => !fork)),
    runConcurrently(
      mergeRequests.filter((mergeRequest) => !skipsFiles(mergeRequest)),
      async (mergeRequest) => {
        await fetchMergeRequestFileList(mergeRequest);

        if (!skipsFileContents()) {
          await fetchMergeRequestFileContents(mergeRequest);
        }
      },
    ),
  ]);

  return mergeRequests;
};

/**
 * Delete the given branch. Failures are ignored, as the branch may already have been deleted when
 * the merge request was merged.
 * @param {string} branch Branch name.
 * @see https://docs.gitlab.com/api/branches/#delete-repository-branch
 */
export const deleteBranch = async (branch) => {
  await deleteRemoteBranch({
    branch,
    // A workflow branch lives in the contributor’s fork with Open Authoring
    path: getBranchPath(branch, getWorkflowRepository()),
    goneStatuses: [404],
  });
};

/**
 * Create a new merge request for the given workflow branch. The merge request is created as a
 * draft, because a newly saved entry always starts with the `draft` status.
 * @param {object} args Arguments.
 * @param {string} args.branch Workflow branch name.
 * @param {string} args.title Merge request title.
 * @param {WorkflowStatus} args.status Status to open the merge request with.
 * @param {string} args.description Merge request description.
 * @returns {Promise<WorkflowPullRequest>} Created merge request.
 * @see https://docs.gitlab.com/api/merge_requests/#create-merge-request
 */
export const createPullRequest = async ({ branch, title, status, description }) => {
  const isDraft = status === 'draft';
  const fork = forkedRepository.current;

  // A merge request is created on the project the branch lives in, which is the contributor’s fork
  // with Open Authoring, and targets the configured project by ID
  const result = /** @type {Record<string, any>} */ (
    await fetchAPI(`/projects/${getProjectId(fork)}/merge_requests`, {
      method: 'POST',
      body: {
        title: draftTitle.format(title, isDraft),
        source_branch: branch,
        target_branch: getBaseBranch(repository),
        description,
        remove_source_branch: true,
        ...(fork
          ? {
              target_project_id: projectIds.base,
              // Let a maintainer amend the contribution on the branch it came from, which is what
              // GitHub does by default for a pull request from a fork
              allow_collaboration: true,
            }
          : // Labelling a merge request requires write access to the configured project, which an
            // Open Authoring contributor doesn’t have. Their status is read from the merge request
            // itself instead
            { labels: getStatusLabel(status) }),
      },
    })
  );

  // Keep the given title rather than stripping the draft prefix from the returned one, which would
  // also strip a title that happens to start with a draft indicator such as `WIP:`
  return { ...toMergeRequest(result, status), title, branch, description };
};

/**
 * Fetch the open merge requests from the given branch to the configured project, whichever branch
 * they go to.
 * @param {string} branch Branch name.
 * @param {(item: Record<string, any>) => boolean} [isWanted] Function to pick the merge requests to
 * return. By default, only those from the configured project itself: a merge request from a fork
 * can have a source branch of the same name, but it isn’t from this branch.
 * @returns {Promise<Record<string, any>[]>} Merge requests returned by the REST API.
 * @see https://docs.gitlab.com/api/merge_requests/#list-project-merge-requests
 */
export const fetchOpenMergeRequests = async (
  branch,
  isWanted = (item) => item.source_project_id === item.target_project_id,
) => {
  const items = /** @type {Record<string, any>[]} */ (
    await fetchAPI(
      `/projects/${getProjectId()}/merge_requests` +
        `?state=opened&source_branch=${encodeURIComponent(branch)}` +
        `&per_page=${MAX_ITEMS.mergeRequests}`,
    )
  );

  return items.filter(isWanted);
};

/**
 * Fetch the merge request as it stands.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<Record<string, any>>} Merge request returned by the REST API.
 * @see https://docs.gitlab.com/api/merge_requests/#get-single-mr
 */
export const fetchMergeRequest = async (pullRequest) =>
  /** @type {Record<string, any>} */ (await fetchAPI(getMergeRequestPath(pullRequest.number)));

/**
 * Update the description of a merge request. The current description is read first and passed to
 * `transform`, so the rest of it is kept as it is.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @param {(description: string) => string} transform Function to get the new description from the
 * current one, which is an empty string if the merge request has none.
 * @returns {Promise<string>} New description.
 * @see https://docs.gitlab.com/api/merge_requests/#update-mr
 */
export const updateDescription = async (pullRequest, transform) => {
  const description = transform((await fetchMergeRequest(pullRequest)).description ?? '');

  await fetchAPI(getMergeRequestPath(pullRequest.number), {
    method: 'PUT',
    body: { description },
  });

  return description;
};
