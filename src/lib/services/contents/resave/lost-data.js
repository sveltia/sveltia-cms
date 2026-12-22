/**
 * Re-saving writes a file from what has been parsed from it, which leaves out what the
 * configuration no longer reads, e.g. the text of a locale that has been removed from a single-file
 * i18n setup. Such a file must not be written, so the old and new file are compared.
 */

import { isObject } from '@sveltia/utils/object';

import { parseEntryFile } from '$lib/services/contents/file/parse';

/**
 * @import { BaseEntryListItem } from '$lib/types/private';
 */

/**
 * Check whether a value holds nothing, so leaving it out of a file loses nothing.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isBlank = (value) =>
  value === undefined ||
  value === null ||
  value === '' ||
  // A TOML date is an object without properties
  (typeof value === 'object' && !(value instanceof Date) && Object.values(value).every(isBlank));

/**
 * Get the items of a list as saved in the new file, which can be a map of the items by one of their
 * values, with the `map_key_field` option of a List field, or an only item, e.g. of an Image field
 * that no longer accepts more than one.
 * @param {any} value Value in the new file.
 * @returns {any[]} Items.
 */
const getSavedItems = (value) => {
  if (Array.isArray(value)) {
    return value;
  }

  return isObject(value) && Object.values(value).every((item) => isObject(item))
    ? Object.values(value)
    : [value];
};

/**
 * Check whether a list anywhere in a value has fewer items in the new file, e.g. because two items
 * have the same key in a map.
 * @param {any} original Value in the old file.
 * @param {any} updated Value in the new file. One that is blank is not looked into, as a property
 * that’s gone is reported on its own.
 * @returns {boolean} Result.
 */
const losesItems = (original, updated) => {
  if (isBlank(updated)) {
    return false;
  }

  if (Array.isArray(original)) {
    const items = original.filter((item) => !isBlank(item));
    const savedItems = getSavedItems(updated);

    return (
      savedItems.length < items.length ||
      // The items of a map may be in another order
      items.some((item) => savedItems.every((savedItem) => losesItems(item, savedItem)))
    );
  }

  return (
    isObject(original) &&
    Object.entries(original).some(([key, value]) => losesItems(value, updated[key]))
  );
};

/**
 * List the top-level properties of the parsed old file that hold something but are missing in the
 * new one, or hold a list that has lost some of its items. A file that is an array, like one
 * storing all the entries of a collection, is compared item by item. An array saved as something
 * else, like a top-level list given the `map_key_field` option, is a change of format, which is
 * what a re-save is for, as long as every item is there.
 * @param {any} original Parsed old file.
 * @param {any} updated Parsed new file.
 * @returns {string[]} Property names.
 */
export const listLostKeys = (original, updated) => {
  if (Array.isArray(original)) {
    if (Array.isArray(updated)) {
      return original.flatMap((item, index) => listLostKeys(item, updated[index]));
    }

    return losesItems(original, updated) ? ['list items'] : [];
  }

  if (!isObject(original)) {
    return [];
  }

  return Object.entries(original)
    .filter(
      ([key, value]) =>
        !isBlank(value) && (isBlank(updated?.[key]) || losesItems(value, updated[key])),
    )
    .map(([key]) => key);
};

/**
 * Find what would be lost by replacing a file with new data.
 * @param {object} args Arguments.
 * @param {string} args.path File path.
 * @param {string} args.original Current text of the file.
 * @param {string} args.data New data.
 * @param {BaseEntryListItem['folder']} args.folder Collection, and collection file if any, the file
 * belongs to.
 * @returns {Promise<string[]>} Names of the properties that would be lost.
 */
export const findLostKeys = async ({ path, original, data, folder }) => {
  const [before, after] = await Promise.all(
    [original, data].map((text) =>
      // Nothing is to be remembered about the file for its next save
      parseEntryFile(/** @type {BaseEntryListItem} */ ({ path, text, folder }), { detached: true }),
    ),
  );

  return listLostKeys(before, after);
};
