import { IndexedDB } from '@sveltia/utils/storage';

import { changeSet, isBranchOverridden } from '$lib/services/backends/branch-selection';
import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import { getCacheOwner } from '$lib/services/backends/git/shared/file-cache';
import { user } from '$lib/services/user/account.svelte';
import { NetworkError } from '$lib/services/utils/networking';
import { getChangeSetBranchName } from '$lib/services/workflow/branch';

/**
 * @import { RepositoryInfo } from '$lib/types/private';
 */

/**
 * Stand in for a function that fetches something, which has to come from the cache instead.
 * @throws {NetworkError} Always.
 */
const fail = async () => {
  throw new NetworkError('The file cache is missing or incomplete.');
};

/**
 * Check whether the cached branch is that of the open change set in the user’s own fork. An Open
 * Authoring contributor’s set is named with the fork’s path, which isn’t known offline, so the
 * repository name is taken from the cached branch. The fork is always owned by the user, and the
 * rest of the name, including the root directory and base branch, has to match exactly.
 * @param {string | undefined} branch Cached branch name.
 * @returns {boolean} Result.
 */
const isForkChangeSetCache = (branch) => {
  const { id } = changeSet.current ?? {};
  const [, owner, repo] = branch?.split('/') ?? [];
  const login = user.account?.login;

  return (
    !!id &&
    !!repo &&
    owner.toLowerCase() === login?.toLowerCase() &&
    getChangeSetBranchName(id, { owner, repo }) === branch
  );
};

/**
 * Load the entry and asset files cached the last time into the stores, without asking the Git
 * service for anything. They’re only used as they are: if the cache is incomplete, or was made for
 * another configuration or by another user, nothing is loaded.
 * @param {RepositoryInfo} repository Repository info. Its `branch` is set to the default branch of
 * the last time if not configured, or to the branch of the open change set in the user’s fork,
 * which {@link changeSet} is pointed at as well.
 * @returns {Promise<void>}
 * @throws {NetworkError} When the files can’t all be loaded from the cache.
 */
export const loadCachedFiles = async (repository) => {
  const metaDB = new IndexedDB(/** @type {string} */ (repository.databaseName), 'meta');

  const {
    last_commit_hash: hash,
    branch,
    branch_overridden: overridden = false,
    owner,
  } = Object.fromEntries(/** @type {[string, any][]} */ (await metaDB.entries()));

  const inForkChangeSet = isForkChangeSetCache(branch);

  // The cache holds the files of one branch only, so it can’t stand in for another one. With no
  // configured branch, the branch of the cache is told from the default one by whether the URL
  // asked for it
  if (
    !hash ||
    owner !== getCacheOwner() ||
    overridden !== isBranchOverridden() ||
    (repository.branch && branch !== repository.branch && !inForkChangeSet)
  ) {
    await fail();
  }

  if (inForkChangeSet) {
    const { id } = /** @type {{ id: string }} */ (changeSet.current);

    changeSet.current = { id, branch };
    repository.branch = branch;
  }

  await fetchAndParseFiles({
    repository,
    // eslint-disable-next-line jsdoc/require-jsdoc
    fetchDefaultBranchName: async () => branch ?? fail(),
    // eslint-disable-next-line jsdoc/require-jsdoc
    fetchLastCommit: async () => ({ hash, message: '' }),
    fetchFileList: fail,
    fetchFileContents: fail,
    // Files whose metadata hasn’t been fetched yet are shown without it
    fetchFileMetadata: fail,
  });
};
