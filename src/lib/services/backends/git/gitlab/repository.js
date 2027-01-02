import { recordBranchAccess } from '$lib/services/backends/branch-access';
import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import {
  createLastCommitError,
  createPermissionError,
  toRepositoryAccessError,
} from '$lib/services/backends/git/shared/errors';
import {
  applyDefaultBranch,
  createBaseURLsGetter,
  getBranchRef,
  REPOSITORY_INFO_PLACEHOLDER,
  updateBaseURLs,
} from '$lib/services/backends/git/shared/repository';
import {
  getChangeSetFork,
  unbornSetBranch,
} from '$lib/services/backends/git/shared/working-repository';
import { isNetworkError } from '$lib/services/utils/networking';
import { forkedRepository, getForkPath, getForkURL } from '$lib/services/workflow/open-authoring';

/**
 * @import { RepositoryBaseURLs, RepositoryInfo, RepositoryPath } from '$lib/types/private';
 */

/**
 * Regular expression to split a GitLab project path into a namespace and a project name. In GitLab
 * terminology, an owner is called a namespace, and a repository is called a project. A namespace
 * can contain a group and a subgroup concatenated with a `/` so we cannot simply use `split('/')`
 * here. A project name should not contain a `/`.
 * @see https://docs.gitlab.com/user/namespace/
 * @see https://gitlab.com/gitlab-org/gitlab/-/merge_requests/80055
 */
const REPO_PATH_REGEX = /(?<owner>.+)\/(?<repo>[^/]+)$/;

/** @type {RepositoryInfo} */
export const repository = { ...REPOSITORY_INFO_PLACEHOLDER };

/**
 * Split a full project path, such as `group/subgroup/project`, into a namespace and a project name.
 * @param {string} path Full project path.
 * @returns {RepositoryPath} Namespace and project name. Both are `undefined` if the path doesn’t
 * contain a slash.
 */
export const parseProjectPath = (path) =>
  /** @type {RepositoryPath} */ (path.match(REPO_PATH_REGEX)?.groups ?? {});

/**
 * Get the URL-encoded project identifier used in the REST API paths, e.g. the `group/project` path
 * with the slash percent-encoded.
 * @param {RepositoryPath} [repoPath] Project to address. Default: the configured project. With Open
 * Authoring the contributor’s fork is passed here, as that’s where their branches live.
 * @returns {string} Project ID.
 */
export const getProjectId = (repoPath) => {
  const { owner, repo } = repoPath ?? repository;

  return encodeURIComponent(`${owner}/${repo}`);
};

/**
 * Get the REST API path of the given branch.
 * @param {string} branch Branch name.
 * @param {RepositoryPath} [repoPath] Project holding the branch. Default: the configured project.
 * @returns {string} Path.
 * @see https://docs.gitlab.com/api/branches/
 */
export const getBranchPath = (branch, repoPath) =>
  `/projects/${getProjectId(repoPath)}/repository/branches/${encodeURIComponent(branch)}`;

/**
 * Commit a branch points at, as the branches API gives it.
 * @typedef {object} BranchCommit
 * @property {string} id Commit SHA.
 * @property {string} committed_date Commit date in ISO 8601 format.
 * @property {string[]} [parent_ids] SHAs of the parent commits.
 */

/**
 * Fetch the commit the given branch points at, along with its date and parents.
 * @param {string} branch Branch name.
 * @param {RepositoryPath} [repoPath] Project holding the branch, e.g. the contributor’s fork with
 * Open Authoring. Default: the configured project.
 * @returns {Promise<BranchCommit | undefined>} Commit, or `undefined` if the branch doesn’t exist.
 * @throws {Error} When the request fails for another reason.
 * @see https://docs.gitlab.com/api/branches/#get-single-repository-branch
 */
export const fetchProjectBranchCommit = async (branch, repoPath) =>
  /** @type {{ commit?: BranchCommit } | undefined} */ (
    await fetchAPIOrUndefined(getBranchPath(branch, repoPath))
  )?.commit;

/**
 * Fetch the SHA of the commit the given branch points at.
 * @param {string} branch Branch name.
 * @param {RepositoryPath} [repoPath] Project holding the branch, e.g. the contributor’s fork with
 * Open Authoring. Default: the configured project.
 * @returns {Promise<string | undefined>} Commit SHA, or `undefined` if the branch doesn’t exist.
 * @throws {Error} When the request fails for another reason.
 * @see https://docs.gitlab.com/api/branches/#get-single-repository-branch
 */
export const fetchProjectBranchHead = async (branch, repoPath) =>
  (await fetchProjectBranchCommit(branch, repoPath))?.id;

/**
 * Generate base URLs for accessing the repository’s resources.
 * @param {string} repoURL The base URL of the repository.
 * @param {string} [branch] The branch name. Could be `undefined` if the branch is not specified in
 * the CMS configuration.
 * @returns {RepositoryBaseURLs} An object containing the tree base URL for browsing files, and the
 * blob base URL for accessing file contents.
 */
export const getBaseURLs = createBaseURLsGetter({
  tree: '/-/tree',
  blob: '/-/blob',
  commit: '/-/commit',
});

const FETCH_USER_PERMISSIONS_QUERY = `
  query($fullPath: ID!) {
    project(fullPath: $fullPath) {
      userPermissions {
        pushCode
      }
    }
  }
`;

/**
 * Ask what the signed-in user may do with the configured project: whether they can see it at all,
 * and whether they can push to it, which takes the Developer role or higher, like Netlify/Decap CMS
 * requires. The permission reflects the user’s effective role, however it’s granted: direct
 * membership, a parent group, or a group invited to the project or to a parent group. It also works
 * for service accounts, which the members API doesn’t return.
 * @returns {Promise<{ found: boolean, canPush: boolean }>} Whether the project is visible to the
 * user, and whether they can push to it. Open Authoring tells the two apart — a contributor can
 * read the project but not push to it — while the regular access check needs both.
 * @throws {Error} When the user has no access to the project, e.g. their token has expired, or the
 * answer couldn’t be determined. See {@link toRepositoryAccessError}.
 * @see https://docs.gitlab.com/api/graphql/reference/#projectpermissions
 * @see https://docs.gitlab.com/user/permissions/
 */
export const fetchProjectPermissions = async () => {
  /** @type {{ project: { userPermissions: { pushCode: boolean } } | null }} */
  let result;

  try {
    result = /** @type {typeof result} */ (await fetchGraphQL(FETCH_USER_PERMISSIONS_QUERY));
  } catch (/** @type {any} */ ex) {
    if (isNetworkError(ex)) {
      throw ex;
    }

    const status = ex?.cause?.status;

    // A project the user can’t see comes back as `null` rather than a 404, so a 404 means the
    // GraphQL endpoint itself is missing, e.g. a misconfigured API root, which is a failed check
    throw toRepositoryAccessError(repository, status === 404 ? undefined : status);
  }

  return { found: !!result.project, canPush: !!result.project?.userPermissions.pushCode };
};

/**
 * Check if the user has write access to the current repository.
 * @throws {Error} If the user can’t push to the repository, or the access couldn’t be checked.
 */
export const checkRepositoryAccess = async () => {
  const { found, canPush } = await fetchProjectPermissions();

  // A project the user can’t see can’t be pushed to either
  if (!canPush) {
    throw createPermissionError(repository.repo, found);
  }
};

/**
 * Check if the user can push to the configured branch, and record it in {@link lockedBranch}. The
 * Developer role is enough to sign in, but a protected branch may only allow Maintainers to push,
 * in which case everything that commits to the branch directly is made read-only up front, rather
 * than failing when the user saves. A failed request leaves the branch writable, as GitLab still
 * refuses a push the user isn’t allowed to make.
 * @see https://docs.gitlab.com/api/branches/#get-single-repository-branch
 * @see https://docs.gitlab.com/user/project/repository/branches/protected/
 */
export const checkBranchAccess = async () => {
  await recordBranchAccess(getBaseBranch(repository), async (branch) => {
    const result = /** @type {{ can_push?: boolean }} */ (await fetchAPI(getBranchPath(branch)));

    return { canPush: result.can_push };
  });
};

const FETCH_DEFAULT_BRANCH_NAME_QUERY = `
  query($fullPath: ID!) {
    project(fullPath: $fullPath) {
      repository {
        rootRef
      }
    }
  }
`;

/**
 * Fetch the repository’s default branch name, which is typically `master` or `main`.
 * @returns {Promise<string>} Branch name.
 * @throws {Error} When the repository could not be found, or when the repository is empty.
 * @see https://docs.gitlab.com/api/graphql/reference/#repository
 */
export const fetchDefaultBranchName = async () => {
  const result = /** @type {{ project: { repository?: { rootRef: string } } }} */ (
    await fetchGraphQL(FETCH_DEFAULT_BRANCH_NAME_QUERY)
  );

  const branch = applyDefaultBranch(repository, {
    found: !!result.project,
    branch: result.project?.repository?.rootRef,
    getBaseURLs,
  });

  return branch;
};

/**
 * @typedef {object} FetchLastCommitResponse
 * @property {object} project Project information.
 * @property {object} project.repository Repository information.
 * @property {object} project.repository.tree Tree information.
 * @property {object} project.repository.tree.lastCommit Last commit information.
 * @property {string} project.repository.tree.lastCommit.sha Commit SHA-1 hash.
 * @property {string} project.repository.tree.lastCommit.message Commit message.
 */

const FETCH_LAST_COMMIT_QUERY = `
  query($fullPath: ID!, $branch: String!) {
    project(fullPath: $fullPath) {
      repository {
        tree(ref: $branch) {
          lastCommit {
            sha
            message
          }
        }
      }
    }
  }
`;

/**
 * Record whether the branch of the contributor’s change set is yet to be created, and point the
 * links to the project at where the set is read from: the base branch of the configured project
 * until then, or the branch in the fork.
 * @param {boolean} unborn Whether the branch is yet to be created.
 */
export const recordUnbornSetBranch = (unborn) => {
  unbornSetBranch.current = unborn;

  updateBaseURLs(repository, {
    branch: unborn ? getBaseBranch(repository) : repository.branch,
    repoURL: unborn ? undefined : getForkURL(repository, forkedRepository.current),
    getBaseURLs,
  });
};

/**
 * Fetch the last commit on the repository.
 * @returns {Promise<{ hash: string, message: string }>} Commit’s SHA-1 hash and message.
 * @throws {Error} When the branch could not be found.
 * @see https://docs.gitlab.com/api/graphql/reference/#tree
 */
export const fetchLastCommit = async () => {
  const { repo, branch } = repository;
  const fork = getChangeSetFork();
  /** @type {FetchLastCommitResponse | undefined} */
  let result;

  if (fork) {
    const forkResult = /** @type {FetchLastCommitResponse} */ (
      await fetchGraphQL(FETCH_LAST_COMMIT_QUERY, {
        fullPath: getForkPath(fork),
        branch: getBranchRef(branch),
      })
    );

    // The branch of a contributor’s change set is only created with the first commit, until which
    // the set reads the base branch of the configured project
    recordUnbornSetBranch(!!forkResult.project && !forkResult.project.repository.tree?.lastCommit);

    result = unbornSetBranch.current ? undefined : forkResult;
  }

  result ??= /** @type {FetchLastCommitResponse} */ (
    await fetchGraphQL(FETCH_LAST_COMMIT_QUERY, {
      branch: getBranchRef(fork ? getBaseBranch(repository) : branch),
    })
  );

  if (!result.project) {
    throw createLastCommitError('repository_not_found', { repo });
  }

  const { lastCommit } = result.project.repository.tree ?? {};

  if (!lastCommit) {
    throw createLastCommitError('branch_not_found', { repo, branch });
  }

  const { sha: hash, message } = lastCommit;

  return { hash, message };
};
