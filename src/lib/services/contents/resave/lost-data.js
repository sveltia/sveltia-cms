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
 * List the top-level properties of the parsed old file that hold something but are missing in the
 * new one. A file that is an array, like one storing all the entries of a collection, is compared
 * item by item. An array saved as something else, like a top-level list given the `map_key_field`
 * option, is a change of format, which is what a re-save is for.
 * @param {any} original Parsed old file.
 * @param {any} updated Parsed new file.
 * @returns {string[]} Property names.
 */
export const listLostKeys = (original, updated) => {
  if (Array.isArray(original)) {
    return Array.isArray(updated)
      ? original.flatMap((item, index) => listLostKeys(item, updated[index]))
      : [];
  }

  if (!isObject(original)) {
    return [];
  }

  return Object.entries(original)
    .filter(([key, value]) => !isBlank(value) && isBlank(updated?.[key]))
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
