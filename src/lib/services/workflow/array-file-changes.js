/*
 * Telling which entries a change set adds or changes in a file storing all the entries of an entry
 * collection, where every entry of the collection has the same path.
 */

import equal from 'fast-deep-equal';

import { backend } from '$lib/services/backends';
import { prepareEntries } from '$lib/services/contents/file/process';

/**
 * @import { BaseEntryListItem, Entry, EntryFolderInfo } from '$lib/types/private';
 */

/**
 * Entry stored in a file holding all the entries of its collection.
 * @typedef {object} ArrayFileEntry
 * @property {Entry} entry Entry as it is on the branch of the set.
 * @property {string} path File path.
 * @property {EntryFolderInfo} folder Entry folder of the collection.
 */

/**
 * Get what an entry holds in each locale, which is compared regardless of its position in the file.
 * @param {Entry} entry Entry.
 * @returns {Record<string, any>} Content by locale.
 */
const getContents = ({ locales }) =>
  Object.fromEntries(Object.entries(locales).map(([locale, { content }]) => [locale, content]));

/**
 * Read the entries of a file as it is on the base branch.
 * @param {string} path File path.
 * @param {EntryFolderInfo} folder Entry folder of the collection.
 * @returns {Promise<Entry[]>} Entries, or an empty list if the base branch doesn’t have the file,
 * or has a malformed one, which the set replaces as a whole.
 * @throws {Error} When the file can’t be read.
 */
const fetchBaseEntries = async (path, folder) => {
  const fetchFileText = backend.current?.fetchFileText;

  if (!fetchFileText) {
    throw new Error('The backend can’t read files.');
  }

  // With a change set open, the branch being worked on is taken to be its base branch
  const text = await fetchFileText(path, { working: true });

  if (text === undefined) {
    return [];
  }

  const file = /** @type {BaseEntryListItem} */ ({
    type: 'entry',
    name: path.slice(path.lastIndexOf('/') + 1),
    path,
    sha: '',
    size: 0,
    text,
    folder,
  });

  // Detached, as this isn’t the file a save starts from
  const { entries, errors } = await prepareEntries([file], { detached: true });

  return errors.length ? [] : entries;
};

/**
 * Leave out the entries of a file that are the same in an earlier version of it. Entries can be
 * reordered or inserted, so they’re matched by content rather than position, and each earlier one
 * accounts for only one entry.
 * @param {Entry[]} entries Entries of the file.
 * @param {Entry[]} baseEntries Entries of the earlier version.
 * @returns {{ changed: Entry[], unmatched: Entry[] }} Added or changed entries, and the earlier
 * ones that have been changed or removed.
 */
export const matchArrayEntries = (entries, baseEntries) => {
  const unmatched = baseEntries.map((entry) => ({ entry, contents: getContents(entry) }));

  const changed = entries.filter((entry) => {
    const contents = getContents(entry);
    const index = unmatched.findIndex((base) => equal(base.contents, contents));

    if (index === -1) {
      return true;
    }

    unmatched.splice(index, 1);

    return false;
  });

  return { changed, unmatched: unmatched.map(({ entry }) => entry) };
};

/**
 * Find the entries a change set adds or changes in the files holding all the entries of their
 * collection. See {@link matchArrayEntries}.
 * @param {ArrayFileEntry[]} arrayEntries Entries of the files the set changes.
 * @returns {Promise<Set<Entry>>} Added or changed entries.
 * @throws {Error} When the base version of a file can’t be read. The entries can’t be told apart
 * then, and an event hook that may block the publishing must not be skipped.
 */
export const findChangedArrayEntries = async (arrayEntries) => {
  const changed = await Promise.all(
    [...Map.groupBy(arrayEntries, ({ path }) => path)].map(async ([path, items]) => {
      const baseEntries = await fetchBaseEntries(path, items[0].folder);

      return matchArrayEntries(
        items.map(({ entry }) => entry),
        baseEntries,
      ).changed;
    }),
  );

  return new Set(changed.flat());
};
