import { compare } from '@sveltia/utils/string';

import { createAssetMoveChanges } from '$lib/services/assets/data/move-change';
import { getOwnedEntryFolderPath } from '$lib/services/assets/entry-folder';
import { getAssetFolder } from '$lib/services/assets/folders';
import { allAssets } from '$lib/services/assets/state';
import {
  getMovedFolders,
  getPathInMovedFolder,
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
 * @returns {{ movedFolders: Map<string, string>, moves: { asset: Asset, path: string }[],
 * deletions: Asset[] }} Folders the entry is leaving, from {@link getMovedFolders}, and the assets
 * to be moved, each with its new path, and to be deleted.
 */
export const planEntryAssetMoves = ({ collection, originalEntry, savingEntry, takenPaths }) => {
  const movedFolders = getMovedFolders({ collection, originalEntry, savingEntry });

  if (!movedFolders.size) {
    return { movedFolders, moves: [], deletions: [] };
  }

  // Only the versions of the assets this entry has: another pull request’s file isn’t moved along
  const assets = /** @type {Asset[]} */ (
    allAssets.current.map((asset) => getEntryAssetVersion(asset, originalEntry)).filter(Boolean)
  );

  /** @type {{ asset: Asset, path: string }[]} */
  const moves = [];
  /** @type {Asset[]} */
  const deletions = [];

  // Files at each path, ignoring case, to tell folders being merged
  const occupied = getSlugKey({ collection })
    ? new Map(assets.map(({ path, sha }) => [foldFileName(path), { path, sha }]))
    : undefined;

  let folders = [...movedFolders];

  if (occupied) {
    // The default locale’s files come first, keeping their names, and the rest in a fixed order
    const { defaultLocale } = collection._i18n;
    const defaultPath = originalEntry.locales[defaultLocale]?.path;
    const defaultFolder = defaultPath && getOwnedEntryFolderPath(collection, defaultPath);

    // An empty string sorts before any path
    folders = folders
      .map(([from, to]) => ({ from, to, rank: from === defaultFolder ? '' : from }))
      .sort((a, b) => compare(a.rank, b.rank))
      .map(({ from, to }) => [from, to]);
    assets.sort((a, b) => compare(a.path, b.path));
  }

  folders.forEach(([oldFolderPath, newFolderPath]) => {
    assets.forEach((asset) => {
      let path = getPathInMovedFolder(asset.path, oldFolderPath, newFolderPath);

      if (path === undefined) {
        return;
      }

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

  return { movedFolders, moves, deletions };
};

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

  const { moves, deletions } = planEntryAssetMoves({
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
