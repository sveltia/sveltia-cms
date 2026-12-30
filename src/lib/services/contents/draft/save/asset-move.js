import { compare } from '@sveltia/utils/string';

import { createAssetMoveChanges } from '$lib/services/assets/data/move-change';
import { getOwnedEntryFolderPath } from '$lib/services/assets/entry-folder';
import { getAssetFolder } from '$lib/services/assets/folders';
import { allAssets } from '$lib/services/assets/state';
import { getCollection } from '$lib/services/contents/collection';
import { isCompanionCollection } from '$lib/services/contents/collection/companion-config';
import { getBaseCollectionName } from '$lib/services/contents/collection/companion-names';
import {
  getKeptFolders,
  getMovedFolders,
  getPathInMovedFolder,
  isInFolders,
} from '$lib/services/contents/draft/save/moved-folders';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import {
  createPath,
  foldFileName,
  getBaseName,
  getDirName,
  renameIfNeeded,
} from '$lib/services/utils/file';
import { getEntryAssetVersion } from '$lib/services/workflow/assets';

/**
 * @import { Asset, Entry, FileChange, InternalCollection } from '$lib/types/private';
 */

/**
 * A companion file of an entry that has been written, whose folder may have moved.
 * @typedef {object} CompanionFileMove
 * @property {InternalCollection} collection Companion collection.
 * @property {Entry} originalEntry Companion entry as it was before the save.
 * @property {Entry} savingEntry Companion entry being saved.
 */

/**
 * What happens to the assets in the folders an entry is leaving.
 * @typedef {object} EntryAssetMovePlan
 * @property {Map<string, string>} movedFolders Folders the entry is leaving, from
 * {@link getMovedFolders}.
 * @property {string[]} keptFolders Folders below them that belong to entries staying where they
 * are, from {@link getKeptFolders}. The assets in them aren’t moved.
 * @property {{ asset: Asset, path: string }[]} moves Assets to be moved, each with its new path.
 * @property {Asset[]} deletions Assets to be deleted.
 */

/**
 * Check whether the folders an entry is leaving can be merged into one, with the `slug_field`
 * option of its collection. The files are then renamed where needed. A companion file is named
 * after the slugs of the main file, so the option of the parent collection applies to it.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file.
 * @returns {boolean} Result.
 */
export const canMergeFolders = ({ collection, isIndexFile }) =>
  !!getSlugKey({
    collection: isCompanionCollection(collection)
      ? /** @type {InternalCollection} */ (getCollection(getBaseCollectionName(collection.name)))
      : collection,
    isIndexFile,
  });

/**
 * Plan what happens to the assets in the folders an entry is leaving. The save commits the plan,
 * the references are rewritten after it, the live preview follows it, and publishing a pull request
 * accepts it alone, so it has to come out the same from the same assets.
 *
 * With the `slug_field` option, the folders named after localized slugs are merged into the default
 * locale’s on the next save. A file whose name is already in use there is dropped if it’s identical
 * to the one there, and otherwise moved under a free name, rather than overwriting the other one.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {Entry} args.originalEntry Entry as it is stored now.
 * @param {Entry} args.savingEntry Same entry with its new paths.
 * @param {Set<string>} args.takenPaths Paths the save writes to apart from the moves.
 * @param {CompanionFileMove[]} [args.companionMoves] Companion files written along with the entry,
 * whose folders are left as well. A folder two files share is only moved once.
 * @returns {EntryAssetMovePlan} Plan.
 */
export const planEntryAssetMoves = ({
  collection,
  originalEntry,
  savingEntry,
  takenPaths,
  companionMoves = [],
}) => {
  const files = [{ collection, originalEntry, savingEntry }, ...companionMoves];
  const movedFolders = new Map(files.flatMap((file) => [...getMovedFolders(file)]));

  if (!movedFolders.size) {
    return { movedFolders, keptFolders: [], moves: [], deletions: [] };
  }

  const keptFolders = getKeptFolders({ collection, originalEntry, movedFolders });

  // Only the versions of the assets this entry has: another pull request’s file isn’t moved along
  const assets = /** @type {Asset[]} */ (
    allAssets.current
      .filter(({ path }) => !isInFolders(path, keptFolders))
      .map((asset) => getEntryAssetVersion(asset, originalEntry))
      .filter(Boolean)
  );

  /** @type {{ asset: Asset, path: string }[]} */
  const moves = [];
  /** @type {Asset[]} */
  const deletions = [];

  // Files at each path, ignoring case, to tell folders being merged
  const occupied = canMergeFolders({ collection })
    ? new Map(assets.map(({ path, sha }) => [foldFileName(path), { path, sha }]))
    : undefined;

  let folders = [...movedFolders];

  if (occupied) {
    // The default locale’s files come first, keeping their names, and the rest in a fixed order
    const { defaultLocale } = collection._i18n;

    const defaultFolders = files.map((file) => {
      const path = file.originalEntry.locales[defaultLocale]?.path;

      return path && getOwnedEntryFolderPath(file.collection, path);
    });

    // An empty string sorts before any path
    folders = folders
      .map(([from, to]) => ({ from, to, rank: defaultFolders.includes(from) ? '' : from }))
      .sort((a, b) => compare(a.rank, b.rank))
      .map(({ from, to }) => [from, to]);
    assets.sort((a, b) => compare(a.path, b.path));
  }

  /** @type {Set<string>} */
  const handledPaths = new Set();

  folders.forEach(([oldFolderPath, newFolderPath]) => {
    assets.forEach((asset) => {
      let path = getPathInMovedFolder(asset.path, oldFolderPath, newFolderPath);

      // An asset can be below more than one of the folders, when one is inside another
      if (path === undefined || handledPaths.has(asset.path)) {
        return;
      }

      handledPaths.add(asset.path);

      const occupant = occupied?.get(foldFileName(path));

      // The destination is already being written in this save, typically because the user
      // replaced the file while moving the entry. Drop the stale copy rather than overwriting the
      // new one with it
      const stale = occupant
        ? occupant.path === path && occupant.sha === asset.sha
        : takenPaths.has(path);

      if (stale) {
        deletions.push(asset);

        return;
      }

      if (occupant && occupied) {
        const folderPath = getDirName(path);

        const names = [...[...occupied.values()].map((file) => file.path), ...takenPaths]
          .filter((filePath) => getDirName(filePath) === folderPath)
          .map(getBaseName);

        path = createPath([folderPath, renameIfNeeded(getBaseName(path), names)]);
      }

      occupied?.set(foldFileName(path), { path, sha: asset.sha });
      moves.push({ asset, path });
    });
  });

  return { movedFolders, keptFolders, moves, deletions };
};

/**
 * Build the file changes that take an entry’s relative assets along when the entry itself is filed
 * elsewhere. With a Hugo-style page bundle — a `path` option like `{{slug}}/_index` combined with a
 * relative `media_folder` — the assets are stored in the entry’s own folder, so moving the entry
 * with the path editor or renaming its slug has to move them too, or the entry would be left
 * pointing at files that stayed behind.
 *
 * Everything below the old folder is taken, including the assets of any descendant entry the
 * `subfolders` mode moves along with this one, as well as files in a subfolder of its own. Without
 * that mode, the entries below stay, and so do the assets in the folders they occupy.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {Entry} [args.originalEntry] Entry as it was before the save. `undefined` for a new entry,
 * which has nothing to move.
 * @param {Entry} args.savingEntry Entry being saved.
 * @param {FileChange[]} args.changes Changes collected so far, which are left untouched. An asset
 * the save already writes to the entry’s new folder wins over the one being moved there.
 * @param {EntryAssetMovePlan} [args.plan] Plan made beforehand for an entry with companion files,
 * which the references have been rewritten after. It’s made from the other arguments by default.
 * @returns {Promise<{ changes: FileChange[], savingAssets: Asset[] }>} Collected changes and the
 * assets to be saved.
 */
export const buildEntryAssetMoveChanges = async ({
  collection,
  fileName,
  originalEntry,
  savingEntry,
  changes,
  plan,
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

  const { moves, deletions } =
    plan ??
    planEntryAssetMoves({
      collection,
      originalEntry,
      savingEntry,
      takenPaths: new Set(changes.map(({ path }) => path)),
    });

  /** @type {FileChange[]} */
  const deleteChanges = deletions.map(({ path, sha }) => ({
    action: 'delete',
    path,
    previousSha: sha,
  }));

  // The assets are read a few at a time, if the backend needs their bytes at all
  const moveChanges = [
    ...deleteChanges,
    ...(await createAssetMoveChanges(
      moves.map(({ asset, path }) => ({ asset, path, name: getBaseName(path) })),
    )),
  ];

  const savingAssets = moves.map(({ asset, path }) => ({
    ...asset,
    path,
    name: getBaseName(path),
  }));

  return { changes: moveChanges, savingAssets };
};
