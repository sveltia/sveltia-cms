import { getAdditions } from '$lib/services/app/additions';
import { createUpdateToast } from '$lib/services/app/update-toast';
import { allAssets } from '$lib/services/assets/state';
import { buildFreshChanges } from '$lib/services/backends/fresh-changes';
import { getLoadedSha } from '$lib/services/backends/git/shared/loaded-files';
import { saveChanges } from '$lib/services/backends/save';
import { allEntries } from '$lib/services/contents';
import { selectedCollection } from '$lib/services/contents/collection';
import { getExistingCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';
import { buildRenumberChanges } from '$lib/services/contents/collection/entries/reorder';
import { getArrayItemTarget } from '$lib/services/contents/draft/save/changes';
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
 * Build the changes a deletion makes to the entries that remain: the ones referencing the deleted
 * entries lose the references, and the ones in a collection with manual reordering enabled are
 * renumbered.
 * @param {InternalEntryCollection | undefined} collection Collection of the deleted entries.
 * @param {Entry[]} entries Entries to be deleted.
 * @returns {Promise<{ changes: FileChange[], savingEntries: Entry[] }>} Collected changes and the
 * entries to be saved.
 * @throws {Error} When removing the references would leave another entry invalid.
 */
const buildRemainingEntryChanges = async (collection, entries) => {
  const targets = collection
    ? planCascadeDeleteOrThrow(
        { collection, entries },
        'Cannot delete entries that other entries require',
      )
    : [];

  // An entry that both referenced a deleted entry and moves up in the order is written once, by the
  // renumber, with the reference already removed
  const { changes: renumberChanges, savingEntries: renumberSavingEntries } =
    await buildRenumberChanges(collection, {
      excludeIds: new Set(entries.map(({ id }) => id)),
      updatedEntries: new Map(targets.map(({ entry }) => [entry.id, entry])),
    });

  const renumberedIds = new Set(renumberSavingEntries.map(({ id }) => id));

  const { changes: cascadeChanges, savingEntries: cascadeSavingEntries } =
    await buildCascadeDeleteChanges({
      targets: targets.filter(({ entry }) => !renumberedIds.has(entry.id)),
    });

  return {
    changes: [...renumberChanges, ...cascadeChanges],
    savingEntries: [...renumberSavingEntries, ...cascadeSavingEntries],
  };
};

/**
 * Delete entries by slugs. The entries referencing them through Relation fields are rewritten, and
 * the remaining ones renumbered, in the same commit so that the deletion is one atomic operation.
 * @param {Entry[]} entries List of entries to be deleted.
 * @param {Asset[]} [assets] List of associated assets to be deleted.
 * @throws {Error} When removing the references would leave another entry invalid. The dialogs
 * report this before the deletion is confirmed, so this is only a safeguard.
 */
export const deleteEntries = async (entries, assets = []) => {
  const collection = /** @type {InternalEntryCollection | undefined} */ (
    selectedCollection.current
  );

  const action = /** @type {const} */ ('delete');

  // The companion files of an entry go with it
  const companionEntries = collection
    ? getExistingCompanionFileEntries(collection.name, entries)
    : [];

  // What’s deleted is what the user has confirmed, so these aren’t looked up again: the commit is
  // refused if a file is no longer the version stated here, on a backend that checks it. They’re
  // in the order of the entries, so the commit message, named after the first one, takes the field
  // values of the same entry
  /** @type {FileChange[]} */
  const deleteChanges = [...entries, ...companionEntries].flatMap((entry) => {
    const { slug } = entry;

    // A single-file i18n entry lists its file once
    return getEntryPaths(entry).map((path) => ({
      action,
      slug,
      path,
      previousSha: getLoadedSha(path),
      // An entry stored in a file with the other entries is removed from the array instead
      ...getArrayItemTarget(entry),
    }));
  });

  const ids = entries.map(({ id }) => id);

  const assetPaths = assets.map(({ path, sha }) => {
    deleteChanges.push({ action, path, previousSha: sha });

    return path;
  });

  // The other entries are rewritten from their latest version, which someone else may have changed
  const { changes, savingEntries, options } = await buildFreshChanges({
    // eslint-disable-next-line jsdoc/require-jsdoc
    build: async () => {
      const rewrites = await buildRemainingEntryChanges(collection, entries);

      return { ...rewrites, changes: [...deleteChanges, ...rewrites.changes] };
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    getOptions: () => ({ commitType: 'delete', collection, entry: entries[0] }),
  });

  await saveChanges({ changes, savingEntries, options });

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
