import { backend } from '$lib/services/backends';
import { getLoadedSha } from '$lib/services/backends/git/shared/loaded-files';

/**
 * @import { IndexedDB } from '@sveltia/utils/storage';
 * @import { RepositoryFileInfo } from '$lib/types/private';
 */

/**
 * Read the current text of a file. The local backend shares the cache with the remote repository,
 * whose files aren’t necessarily the ones on the disk, so they are read from there. The cache is
 * also shared with other tabs, which can work on another branch, so it’s only used for the version
 * this tab has loaded, which is the one a commit states it changes.
 * @param {string} path File path.
 * @param {IndexedDB} [cacheDB] File cache database, when available.
 * @returns {Promise<string | undefined>} Text, or `undefined` if it can’t be read.
 */
export const readFileText = async (path, cacheDB) => {
  const { fetchFileText, isGit } = backend.current ?? {};

  const cached = isGit
    ? /** @type {RepositoryFileInfo | undefined} */ (await cacheDB?.get(path))
    : undefined;

  const loadedSha = getLoadedSha(path);
  // The version another tab has cached may be unknown, as may the one here, which is no match
  const text = loadedSha && cached?.sha === loadedSha ? cached.text : undefined;

  // The file is compared with the branch it’s saved to, which can be one chosen in the URL
  return text ?? (await fetchFileText?.(path, { working: true }));
};
