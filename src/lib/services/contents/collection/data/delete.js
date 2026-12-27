import { getAdditions } from '$lib/services/app/additions';
import { createUpdateToast } from '$lib/services/app/update-toast';
import { allAssets } from '$lib/services/assets/state';
import { saveChanges } from '$lib/services/backends/save';
import { allEntries } from '$lib/services/contents';
import { selectedCollection } from '$lib/services/contents/collection';
import { getExistingCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';
import { buildRenumberChanges } from '$lib/services/contents/collection/entries/reorder';
import { getArrayItemTarget } from '$lib/services/contents/draft/save/changes';
import { getPreviousSha, resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import { getEntryKey } from '$lib/services/contents/entry/entry-key';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import {
  buildCascadeDeleteChanges,
  planCascadeDeleteOrThrow,
} from '$lib/services/contents/entry/relations/cascade/delete';
import { runConcurrently } from '$lib/services/utils/scheduling';

/**
 * @import { Asset, Entry, FileChange, InternalEntryCollection } from '$lib/types/private';
 */

/**
 * Update the stores after deleting entries.
 * @param {object} args Arguments.
 * @param {string[]} args.ids List of entry IDs.
 * @param {string[]} args.assetPaths List of associated asset paths.
 * @param {string[]} [args.companionIds] IDs of the companion entries deleted along with the
 * entries, which aren’t counted.
 */
export const updateStores = ({ ids, assetPaths, companionIds = [] }) => {
  const _allEntries = allEntries.current;
  const idSet = new Set([...ids, ...companionIds]);

  allEntries.current = _allEntries.filter((file) => !idSet.has(file.id));

  contentUpdatesToast.current = createUpdateToast({
    deleted: true,
    count: ids.length,
  });

  if (assetPaths.length) {
    const assetPathSet = new Set(assetPaths);

    allAssets.current = allAssets.current.filter((asset) => !assetPathSet.has(asset.path));
  }
};

/**
 * Delete entries by slugs. The entries referencing them through Relation fields are rewritten in
 * the same commit so that no reference is left dangling.
 * @param {Entry[]} entries List of entries to be deleted.
 * @param {Asset[]} [assets] List of associated assets to be deleted.
 * @throws {Error} When removing the references would leave another entry invalid. The dialogs
 * report this before the deletion is confirmed, so this is only a safeguard.
 */
export const deleteEntries = async (entries, assets = []) => {
  const collection = /** @type {InternalEntryCollection | undefined} */ (
    selectedCollection.current
  );

  const targets = collection
    ? planCascadeDeleteOrThrow(
        { collection, entries },
        'Cannot delete entries that other entries require',
      )
    : [];

  const cacheDB = resolveCacheDB();
  const action = /** @type {const} */ ('delete');

  // The companion files of an entry go with it
  const companionEntries = collection
    ? getExistingCompanionFileEntries(collection.name, entries)
    : [];

  const entryChanges = await Promise.all(
    [...entries, ...companionEntries].map(async (entry) => {
      const { slug } = entry;

      return Promise.all(
        // A single-file i18n entry lists its file once
        getEntryPaths(entry).map(async (path) => {
          const previousSha = await getPreviousSha({ cacheDB, previousPath: path });

          // An entry stored in a file with the other entries is removed from the array instead
          return { action, slug, path, previousSha, ...getArrayItemTarget(entry) };
        }),
      );
    }),
  );

  // The changes are in the order of the entries, so the commit message, named after the first one,
  // takes the field values of the same entry
  /** @type {FileChange[]} */
  const changes = entryChanges.flat();
  const ids = entries.map(({ id }) => id);

  const assetPaths = assets.map(({ path, sha }) => {
    changes.push({ action, path, previousSha: sha });

    return path;
  });

  // When the collection has manual reordering enabled, bundle the renumber updates of the remaining
  // entries into the same commit so that delete + renumber is one atomic operation. The same
  // file-cache handle is reused to avoid opening a second IndexedDB connection. An entry that both
  // referenced a deleted entry and moves up in the order is written once, by the renumber, with
  // the reference already removed
  const { changes: renumberChanges, savingEntries: renumberSavingEntries } =
    await buildRenumberChanges(collection, {
      excludeIds: new Set(ids),
      updatedEntries: new Map(targets.map(({ entry }) => [entry.id, entry])),
      cacheDB,
    });

  const renumberedIds = new Set(renumberSavingEntries.map(({ id }) => id));

  const { changes: cascadeChanges, savingEntries: cascadeSavingEntries } =
    await buildCascadeDeleteChanges({
      targets: targets.filter(({ entry }) => !renumberedIds.has(entry.id)),
      cacheDB,
    });

  changes.push(...renumberChanges, ...cascadeChanges);

  await saveChanges({
    changes,
    savingEntries: [...renumberSavingEntries, ...cascadeSavingEntries],
    options: {
      commitType: 'delete',
      collection: selectedCollection.current,
      entry: entries[0],
    },
  });

  updateStores({ ids, assetPaths, companionIds: companionEntries.map(({ id }) => id) });

  const additions = getAdditions();

  // Comments kept by Sveltia CMS Additions go with their entry, in the background. Only a few
  // requests are sent at a time, as each entry needs one when the comment counts are unknown
  if (collection && additions) {
    runConcurrently(entries, ({ subPath }) =>
      additions.deleteEntryComments(getEntryKey(collection.name, subPath)),
    );
  }
};
