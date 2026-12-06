import { createAssetMoveChanges } from '$lib/services/assets/data/move-change';
import { getOwnedEntryFolderPath } from '$lib/services/assets/entry-folder';
import { getAssetFolder } from '$lib/services/assets/folders';
import { allAssets } from '$lib/services/assets/state';
import { getEntryAssetVersion } from '$lib/services/workflow/assets';

/**
 * @import { Asset, Entry, FileChange, InternalCollection } from '$lib/types/private';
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

/**
 * Build the file changes that take an entry’s relative assets along when the entry itself is filed
 * elsewhere. With a Hugo-style page bundle — a `path` option like `{{slug}}/_index` combined with a
 * relative `media_folder` — the assets are stored in the entry’s own folder, so moving the entry
 * with the path editor or renaming its slug has to move them too, or the entry would be left
 * pointing at files that stayed behind.
 *
 * Everything below the old folder is taken, including the assets of any descendant entry the
 * `subfolders` mode moves along with this one, as well as files in a subfolder of its own.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {Entry} [args.originalEntry] Entry as it was before the save. `undefined` for a new entry,
 * which has nothing to move.
 * @param {Entry} args.savingEntry Entry being saved.
 * @param {FileChange[]} args.changes Changes collected so far, which are left untouched. An asset
 * the save already writes to the entry’s new folder wins over the one being moved there.
 * @returns {Promise<{ changes: FileChange[], savingAssets: Asset[] }>} Collected changes and the
 * assets to be saved.
 */
export const buildEntryAssetMoveChanges = async ({
  collection,
  fileName,
  originalEntry,
  savingEntry,
  changes,
}) => {
  /** @type {{ changes: FileChange[], savingAssets: Asset[] }} */
  const noChanges = { changes: [], savingAssets: [] };

  // Assets are only bound to an entry when the collection stores them at a relative path
  if (
    !originalEntry ||
    !getAssetFolder({ collectionName: collection.name, fileName })?.entryRelative
  ) {
    return noChanges;
  }

  const movedFolders = getMovedFolders({ collection, originalEntry, savingEntry });

  if (!movedFolders.size) {
    return noChanges;
  }

  const takenPaths = new Set(changes.map(({ path }) => path));

  // Only the versions of the assets this entry has: another pull request’s file isn’t moved along
  const assets = /** @type {Asset[]} */ (
    allAssets.current.map((asset) => getEntryAssetVersion(asset, originalEntry)).filter(Boolean)
  );

  /** @type {FileChange[]} */
  const deleteChanges = [];
  /** @type {{ asset: Asset, path: string }[]} */
  const moves = [];

  movedFolders.forEach((newFolderPath, oldFolderPath) => {
    assets.forEach((asset) => {
      const path = getPathInMovedFolder(asset.path, oldFolderPath, newFolderPath);

      if (path === undefined) {
        return;
      }

      // The destination is already being written in this save, typically because the user
      // replaced the file while moving the entry. Drop the stale copy rather than overwriting the
      // new one with it
      if (takenPaths.has(path)) {
        deleteChanges.push({ action: 'delete', path: asset.path, previousSha: asset.sha });
      } else {
        moves.push({ asset, path });
      }
    });
  });

  // The assets are read a few at a time, if the backend needs their bytes at all
  const moveChanges = [...deleteChanges, ...(await createAssetMoveChanges(moves))];
  const savingAssets = moves.map(({ asset, path }) => ({ ...asset, path }));

  return { changes: moveChanges, savingAssets };
};
