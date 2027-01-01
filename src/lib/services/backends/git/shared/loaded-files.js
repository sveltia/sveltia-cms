/**
 * @import { BaseFileListItemProps, CommitResults, FileChange } from '$lib/types/private';
 */

/**
 * Blob SHAs of the files the stores of this tab reflect, keyed by path. The IndexedDB file cache
 * can’t tell this, as it’s shared by all the tabs of the browser: another tab may have refreshed
 * it, so a file it already has may still be stale in this tab’s stores. This is what tells which
 * files have changed since the last fetch, and what a commit states as the version of a file it
 * changes.
 * @type {Map<string, string>}
 */
const loadedFiles = new Map();

/**
 * Forget all the files, e.g. when the site data is discarded.
 */
export const clearLoadedFiles = () => {
  loadedFiles.clear();
};

/**
 * Record the files the stores have just been updated with, replacing the ones recorded before.
 * @param {Pick<BaseFileListItemProps, 'path' | 'sha'>[]} files Complete list of the files.
 */
export const setLoadedFiles = (files) => {
  loadedFiles.clear();
  files.forEach(({ path, sha }) => {
    loadedFiles.set(path, sha);
  });
};

/**
 * Get the blob SHA of the version of a file the stores reflect.
 * @param {string} path File path.
 * @returns {string | undefined} SHA, or `undefined` if not known.
 */
export const getLoadedSha = (path) => loadedFiles.get(path);

/**
 * Apply the user’s own commit, which the stores have just been updated with. A file whose new SHA
 * isn’t known is forgotten, so it counts as changed on the next fetch.
 * @param {FileChange[]} changes Committed changes.
 * @param {CommitResults['files']} files Committed files, with their new Git object IDs.
 */
export const applyLoadedFileChanges = (changes, files) => {
  // The paths vacated are forgotten first, as another change in the commit may fill one of them
  changes.forEach(({ action, path, previousPath }) => {
    if (action === 'delete') {
      loadedFiles.delete(path);
    } else if (action === 'move' && previousPath) {
      loadedFiles.delete(previousPath);
    }
  });

  changes.forEach(({ action, path }) => {
    if (action === 'delete') {
      return;
    }

    const sha = files[path]?.sha;

    if (sha) {
      loadedFiles.set(path, sha);
    } else {
      loadedFiles.delete(path);
    }
  });
};
