/**
 * Work out which entries a save gives another place, which can change the URLs of their pages.
 */

import { allEntries } from '$lib/services/contents';
import { planNestedMoves } from '$lib/services/contents/collection/nested/move';
import { collectRenameTargets } from '$lib/services/contents/entry/relations/cascade/update';

/**
 * @import { Entry, InternalCollection, InternalCollectionFile } from '$lib/types/private';
 */

/**
 * Two versions of an entry, whose page may be at another URL in the later one.
 * @typedef {object} Relocation
 * @property {string} id ID of the entry in the store, which a version in a pull request doesn’t
 * have.
 * @property {Entry} before Entry before the save.
 * @property {Entry} after Entry as it’s going to be.
 */

/**
 * @typedef {object} RelocationArgs
 * @property {InternalCollection} collection Collection of the entry being saved.
 * @property {InternalCollectionFile} [collectionFile] Collection file of the entry.
 * @property {Entry} [originalEntry] Entry before the save. `undefined` for a new entry.
 * @property {Entry} savingEntry Entry being saved.
 */

/**
 * Get the entries that may be at another URL after a save: the one being saved, whose path can
 * depend on any of its values, those referring to it, whose path can depend on the reference, and
 * those below it that move along in a nested collection.
 * @param {RelocationArgs} args Arguments.
 * @returns {Relocation[]} Entries, the one being saved first.
 */
export const getRelocations = ({ collection, collectionFile, originalEntry, savingEntry }) => {
  if (!originalEntry) {
    return [];
  }

  const args = { collection, originalEntry, savingEntry };

  // A reference made by an editor component is in a body, which no path depends on
  const referrers = new Map(
    collectRenameTargets({ ...args, collectionFile, components: false }).map(({ entry }) => [
      entry.id,
      entry,
    ]),
  );

  const { descendants, relocate } = planNestedMoves(args);

  const movedEntries = new Map(
    descendants.flatMap((entry) => {
      const after = relocate(referrers.get(entry.id) ?? entry);

      return after ? [[entry.id, after]] : [];
    }),
  );

  const others = new Map([...referrers, ...movedEntries]);

  return [
    { id: originalEntry.id, before: originalEntry, after: savingEntry },
    ...(others.size ? allEntries.current : []).flatMap((before) => {
      const after = others.get(before.id);

      return after ? [{ id: before.id, before, after }] : [];
    }),
  ];
};

/**
 * Get the entries that may be at another URL after a save to an entry that already has a pull
 * request and a published version. A link on the branch can lead to either the published URL or the
 * one an earlier save in the pull request has given.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the entry being saved.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the entry.
 * @param {Entry} args.publishedEntry Published version of the entry.
 * @param {Entry} args.branchEntry Entry as it is in the pull request.
 * @param {Entry} args.savingEntry Entry being saved.
 * @returns {Relocation[]} Entries, first from their published places, and then from those in the
 * pull request.
 */
export const getBranchRelocations = ({ publishedEntry, branchEntry, savingEntry, ...args }) => {
  const targetArgs = { ...args, originalEntry: publishedEntry };
  const published = getRelocations({ ...targetArgs, savingEntry });
  const branch = getRelocations({ ...targetArgs, savingEntry: branchEntry });
  const destinations = new Map(published.map(({ id, after }) => [id, after]));

  return [
    ...published,
    ...branch.map(({ id, before, after }) => ({
      id,
      before: after,
      after: destinations.get(id) ?? before,
    })),
  ];
};
