/**
 * Re-saving writes a file from what has been parsed from it, which leaves out what the
 * configuration no longer reads, e.g. the text of a locale that has been removed from a single-file
 * i18n setup. Such a file must not be written, so the old and new file are compared.
 */

import { parseEntryFile } from '$lib/services/contents/file/parse';
import { listLostKeys } from '$lib/services/contents/resave/lost-keys';

/**
 * @import { BaseEntryListItem } from '$lib/types/private';
 */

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
