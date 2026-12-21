import { IndexedDB } from '@sveltia/utils/storage';

import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import { getCacheOwner } from '$lib/services/backends/git/shared/file-cache';
import { NetworkError } from '$lib/services/utils/networking';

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
 * Load the entry and asset files cached the last time into the stores, without asking the Git
 * service for anything. They’re only used as they are: if the cache is incomplete, or was made for
 * another configuration or by another user, nothing is loaded.
 * @param {RepositoryInfo} repository Repository info. Its `branch` is set to the default branch of
 * the last time if not configured.
 * @returns {Promise<void>}
 * @throws {NetworkError} When the files can’t all be loaded from the cache.
 */
export const loadCachedFiles = async (repository) => {
  const metaDB = new IndexedDB(/** @type {string} */ (repository.databaseName), 'meta');

  const {
    last_commit_hash: hash,
    branch,
    owner,
  } = Object.fromEntries(/** @type {[string, any][]} */ (await metaDB.entries()));

  if (!hash || owner !== getCacheOwner()) {
    await fail();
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
