import { recordBranchAccess } from '$lib/services/backends/branch-access';
import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import {
  createLastCommitError,
  createPermissionError,
  toRepositoryAccessError,
} from '$lib/services/backends/git/shared/errors';
import {
  applyDefaultBranch,
  createBaseURLsGetter,
  getRepositoryPath,
  getRestBranchPath,
  REPOSITORY_INFO_PLACEHOLDER,
} from '$lib/services/backends/git/shared/repository';
import { resolveWorkingRepository } from '$lib/services/backends/git/shared/working-repository';
import { user } from '$lib/services/user/account.svelte';
import { getOrCreateAsync } from '$lib/services/utils/cache';
import { isNetworkError } from '$lib/services/utils/networking';
import { encodePathSegments } from '$lib/services/utils/url';

/**
 * @import { RepositoryBaseURLs, RepositoryInfo, RepositoryPath } from '$lib/types/private';
 */

/**
 * Placeholder for repository information.
 * @type {RepositoryInfo}
 */
export const repository = { ...REPOSITORY_INFO_PLACEHOLDER };

/**
 * Cache for repository information to avoid multiple API calls. The information includes the
 * signed-in user’s permissions, so it’s keyed by the ID of the user it was fetched for, and only
 * the current user’s is kept. The request is cached rather than its result, so callers asking at
 * the same time, like the access check and the default branch lookup, share one request.
 * @type {Map<number | undefined, Promise<Record<string, any>>>}
 */
const repositoryInfoCache = new Map();
/**
 * Last response of the branch endpoint, along with the branch and user it was fetched for. The
 * last commit and the user’s branch permissions come from the same endpoint, and the permissions
 * are checked right after the last commit is fetched on the initial load, so they’re read from
 * here rather than requested again.
 * @type {{ branch: string, userId: number | undefined, result: Record<string, any> } | undefined}
 */
let lastBranchResponse;

/**
 * Reset the repository info cache. Used for testing.
 */
export const _resetRepositoryInfoCache = () => {
  repositoryInfoCache.clear();
  lastBranchResponse = undefined;
};

/**
 * Generate base URLs for accessing the repository’s resources.
 * @param {string} repoURL The base URL of the repository.
 * @param {string} [branch] The branch name. Could be `undefined` if the branch is not specified in
 * the CMS configuration.
 * @returns {RepositoryBaseURLs} An object containing the tree base URL for browsing files, and the
 * blob base URL for accessing file contents.
 */
export const getBaseURLs = createBaseURLsGetter({
  tree: '/src/branch',
  blob: '/src/branch',
  commit: '/commit',
});

/**
 * Get the repository information.
 * @returns {Promise<Record<string, any>>} Repository information.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGet
 */
export const getRepositoryInfo = () => {
  const userId = user.account?.id;

  // Another user may have signed in on the same page, e.g. after a read-only account was refused,
  // and their permissions are not the previous user’s
  if (!repositoryInfoCache.has(userId)) {
    repositoryInfoCache.clear();
  }

  // A failure isn’t remembered, so a later call can try again
  return getOrCreateAsync(
    repositoryInfoCache,
    userId,
    () => /** @type {Promise<Record<string, any>>} */ (fetchAPI(getRepositoryPath(repository))),
  );
};

/**
 * Fetch the configured branch, which includes its last commit and the signed-in user’s permissions
 * on it. The response is kept for {@link checkBranchAccess}.
 * @returns {Promise<Record<string, any>>} Branch information.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetBranch
 */
export const fetchBranch = async () => {
  const branch = String(repository.branch);
  const userId = user.account?.id;

  const result = /** @type {Record<string, any>} */ (
    await fetchAPI(getRestBranchPath(resolveWorkingRepository(repository), branch))
  );

  lastBranchResponse = { branch, userId, result };

  return result;
};

/**
 * Fetch a single commit, with its parents and, optionally, the files it has changed. The diff
 * statistics and the signature verification aren’t needed, which saves the instance the work.
 * @param {string} sha Commit SHA.
 * @param {RepositoryPath} [repoPath] Repository holding the commit. Default: the configured one.
 * @param {object} [options] Options.
 * @param {boolean} [options.files] Whether to list the files the commit has changed.
 * @returns {Promise<Record<string, any>>} Commit.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetSingleCommit
 */
export const fetchCommit = async (sha, repoPath = repository, { files = false } = {}) =>
  /** @type {Record<string, any>} */ (
    await fetchAPI(
      `${getRepositoryPath(repoPath)}/git/commits/${sha}?stat=false&verification=false${
        files ? '' : '&files=false'
      }`,
    )
  );

/**
 * Fetch the commit the given branch points at. Unlike {@link fetchBranch}, the branch can live in
 * any repository, e.g. the contributor’s fork with Open Authoring, and the response isn’t kept.
 * @param {string} branch Branch name.
 * @param {RepositoryPath} [repoPath] Repository holding the branch. Default: the configured one.
 * @returns {Promise<{ id: string, message?: string } | undefined>} Commit, or `undefined` if the
 * branch doesn’t exist.
 * @throws {Error} When the request fails for another reason.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetBranch
 */
export const fetchBranchCommit = async (branch, repoPath = repository) =>
  /** @type {{ commit?: { id: string, message?: string } } | undefined} */ (
    await fetchAPIOrUndefined(getRestBranchPath(repoPath, branch))
  )?.commit;

/**
 * Fetch the last commit on the repository.
 * @returns {Promise<{ hash: string, message: string }>} Commit’s SHA-1 hash and message.
 * @throws {Error} When the branch could not be found, or the request failed.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetSingleCommit
 */
export const fetchLastCommit = async () => {
  const { repo, branch } = repository;

  try {
    const {
      commit: { id: hash, message },
    } = /** @type {{ commit: { id: string, message: string }}} */ (await fetchBranch());

    return { hash, message };
  } catch (/** @type {any} */ ex) {
    // Only a 404 means the branch is missing. Anything else, like an expired token or an outage,
    // would be misreported as a missing branch, so pass it on as is
    if (ex.cause?.status !== 404) {
      throw ex;
    }

    throw createLastCommitError('branch_not_found', { repo, branch });
  }
};

/**
 * Fetch the signed-in user’s access to the configured repository, which reports the authenticated
 * user’s own permissions. A private repository answers a request from someone without access with a
 * 404 rather than a 403, so its existence isn’t leaked. Open Authoring takes being unable to read
 * it as a dead end rather than a reason to fall back to a fork.
 * @returns {Promise<{ canRead: boolean, canWrite: boolean }>} Repository access.
 * @throws {Error} When the user has no access to the repository, or the answer couldn’t be
 * determined — which is not the same thing.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGet
 */
export const fetchRepositoryAccess = async () => {
  /** @type {Record<string, any>} */
  let result;

  try {
    result = await getRepositoryInfo();
  } catch (/** @type {any} */ ex) {
    if (isNetworkError(ex)) {
      throw ex;
    }

    // A refusal, including an expired token, carries the message the sign-in flow looks for to
    // drop the cached credentials, while a rate limit or an outage is a failed check, as reading
    // it as “no write access” would offer a maintainer a copy of a repository they can already
    // write to
    throw toRepositoryAccessError(repository, ex?.cause?.status);
  }

  return { canRead: !!result.permissions?.pull, canWrite: !!result.permissions?.push };
};

/**
 * Check if the user has write access to the current repository, like Netlify/Decap CMS requires.
 * @throws {Error} If the user can’t push to the repository, the repository doesn’t exist, or the
 * access couldn’t be checked.
 */
export const checkRepositoryAccess = async () => {
  const { canRead, canWrite } = await fetchRepositoryAccess();

  if (!canWrite) {
    // A repository that comes back without read permission, e.g. one with limited visibility, isn’t
    // one the user can work with at all, so it’s no access rather than missing write access
    throw createPermissionError(repository.repo, canRead);
  }
};

/**
 * Check if the user can push to and merge into the configured branch, and record it in
 * {@link lockedBranch} and {@link mergeLockedBranch}. Write access is enough to sign in, but a
 * protected branch may only allow some users to push or merge, in which case everything that would
 * fail is made read-only or hidden up front. A failed request leaves the branch writable, as
 * Gitea/Forgejo still refuses a push or merge the user isn’t allowed to make.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetBranch
 */
export const checkBranchAccess = async () => {
  const branch = getBaseBranch(repository);
  // Read the response the last commit was just fetched with, if it’s for this branch and user. It’s
  // only used once, so a later check doesn’t go by permissions fetched long ago
  const cached = lastBranchResponse;

  lastBranchResponse = undefined;

  await recordBranchAccess(branch, async (_branch) => {
    const result = /** @type {{ user_can_push?: boolean, user_can_merge?: boolean }} */ (
      cached?.branch === _branch && cached.userId === user.account?.id
        ? cached.result
        : await fetchAPI(getRestBranchPath(repository, _branch))
    );

    return { canPush: result.user_can_push, canMerge: result.user_can_merge };
  });
};

/**
 * Fetch the repository’s default branch name, which is typically `master` or `main`.
 * @returns {Promise<string>} Branch name.
 * @throws {Error} When the repository could not be found, or when the repository is empty.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGet
 */
export const fetchDefaultBranchName = async () => {
  // A request that fails means the repository could not be read at all, which `applyDefaultBranch`
  // reports as a missing repository; a repository that was read but has no default branch is empty
  const info = await getRepositoryInfo().catch(() => undefined);

  return applyDefaultBranch(repository, {
    found: !!info,
    branch: info?.default_branch,
    getBaseURLs,
  });
};

/**
 * Look up a Git reference by its full name.
 * @param {string} ref Full reference name, e.g. `refs/pull/1/head`.
 * @param {RepositoryPath} repoPath Repository to read from.
 * @returns {Promise<string | undefined>} SHA of the object the reference points at, or `undefined`
 * if there is no such reference.
 * @throws {Error} When the request fails for any reason other than the reference not being found.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoListGitRefs
 */
export const fetchRefSHA = async (ref, repoPath) => {
  const result = /** @type {Record<string, any> | Record<string, any>[] | undefined} */ (
    await fetchAPIOrUndefined(`${getRepositoryPath(repoPath)}/git/${encodePathSegments(ref)}`)
  );

  if (!result) {
    return undefined;
  }

  // The path is a prefix filter, which the instance answers with a list even when a single
  // reference matches it exactly, so the one asked for is picked out
  const match = (Array.isArray(result) ? result : [result]).find((item) => item.ref === ref);

  return match?.object?.sha;
};
