import { getEntriesByCollection } from '$lib/services/contents/collection/entries';

/**
 * @import { Entry, InternalEntryCollection } from '$lib/types/private';
 */

/**
 * Get the given entries as they are in the store now, rather than as they were when the user
 * started working on them, so that rewriting them doesn’t undo a change someone else has made in
 * the meantime. A fetch carries an entry’s ID over to its changed version.
 * @param {InternalEntryCollection} collection Entry collection.
 * @param {Entry[]} entries Entries, possibly outdated.
 * @returns {Entry[]} Current entries, in the same order. An entry deleted in the meantime is left
 * out.
 */
export const getCurrentEntries = (collection, entries) => {
  const currentEntries = new Map(
    getEntriesByCollection(collection.name).map((entry) => [entry.id, entry]),
  );

  return entries.flatMap(({ id }) => currentEntries.get(id) ?? []);
};
