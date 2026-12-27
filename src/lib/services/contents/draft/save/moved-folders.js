import { getOwnedEntryFolderPath } from '$lib/services/assets/entry-folder';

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
