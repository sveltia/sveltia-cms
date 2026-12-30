import { getOwnedEntryFolderPath } from '$lib/services/assets/entry-folder';
import { getEntriesInCollectionFolder } from '$lib/services/contents/collection/entries';
import { hasNestedFileEntries } from '$lib/services/contents/collection/nested';

/**
 * @import { Entry, InternalCollection } from '$lib/types/private';
 */

/**
 * Work out which folders the entry has vacated, keyed by the folder it left behind. With a
 * multi-folder i18n structure each locale has a folder of its own, so there can be more than one.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {Entry} args.originalEntry Entry as it is stored now.
 * @param {Entry} args.savingEntry Same entry with its new paths.
 * @returns {Map<string, string>} Key is the old folder path, value is the new one.
 */
export const getMovedFolders = ({ collection, originalEntry, savingEntry }) => {
  /** @type {Map<string, string>} */
  const movedFolders = new Map();

  Object.entries(savingEntry.locales).forEach(([locale, { path }]) => {
    const previousPath = originalEntry.locales[locale]?.path;

    if (!previousPath) {
      return;
    }

    const oldFolderPath = getOwnedEntryFolderPath(collection, previousPath);
    const newFolderPath = getOwnedEntryFolderPath(collection, path);

    if (oldFolderPath && newFolderPath && oldFolderPath !== newFolderPath) {
      movedFolders.set(oldFolderPath, newFolderPath);
    }
  });

  return movedFolders;
};

/**
 * Check whether a file or folder is in one of the given folders, at any depth.
 * @param {string} path File or folder path.
 * @param {string[]} folderPaths Folder paths.
 * @returns {boolean} Result.
 */
export const isInFolders = (path, folderPaths) =>
  folderPaths.some((folderPath) => path.startsWith(`${folderPath}/`));

/**
 * Get the folders below the ones an entry is leaving that belong to other entries staying where
 * they are. In a nested collection of regular files, a `path` option like `{{year}}/{{slug}}` gives
 * `2026/tools.md` the `2026/tools` folder, which can hold pages with media of their own, like
 * `2026/tools/drill.md`. In any other nested collection, those pages are moved along.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {Entry} args.originalEntry Entry as it is stored now.
 * @param {Map<string, string>} args.movedFolders Folders the entry is leaving, from
 * {@link getMovedFolders}.
 * @returns {string[]} Folder paths.
 */
export const getKeptFolders = ({ collection, originalEntry, movedFolders }) => {
  if (!movedFolders.size || !hasNestedFileEntries(collection)) {
    return [];
  }

  const oldFolderPaths = [...movedFolders.keys()];

  return getEntriesInCollectionFolder(collection.name)
    .filter(({ id }) => id !== originalEntry.id)
    .flatMap(({ locales }) => Object.values(locales))
    .map(({ path }) => getOwnedEntryFolderPath(collection, path))
    .filter((folderPath) => folderPath !== undefined)
    .filter((folderPath) => isInFolders(folderPath, oldFolderPaths));
};

/**
 * Get the path a file goes to when the folder holding it moves, along with the entry that owns the
 * folder.
 * @param {string} path File path.
 * @param {string} oldFolderPath Path of the folder being moved.
 * @param {string} newFolderPath Path the folder is moved to.
 * @returns {string | undefined} New path, or `undefined` if the file isn’t in the folder.
 */
export const getPathInMovedFolder = (path, oldFolderPath, newFolderPath) =>
  path.startsWith(`${oldFolderPath}/`)
    ? `${newFolderPath}${path.slice(oldFolderPath.length)}`
    : undefined;
