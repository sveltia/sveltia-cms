/**
 * Remember the content files sent to the repository in a save that has failed, so the changes
 * aren’t applied twice to the ones that have landed when the user saves again.
 */

import { isSameText } from '$lib/services/contents/resave';

/**
 * @import { FileChange } from '$lib/types/private';
 */

/**
 * Text each planned change has been made to.
 * @type {WeakMap<FileChange, string>}
 */
const baseTexts = new WeakMap();
/**
 * Files sent to the repository in a save that has failed, keyed by path, with the text they were
 * made from. A large save can be split into several commits, so some of them may have landed.
 * @type {Map<string, { data: string, baseText: string }>}
 */
const sentFiles = new Map();

/**
 * Note the text a planned change has been made to.
 * @param {FileChange} change Change.
 * @param {string} baseText Text.
 */
export const setBaseText = (change, baseText) => {
  baseTexts.set(change, baseText);
};

/**
 * Remember the files sent in a save that has failed. Applying the changes again to the ones that
 * have landed would e.g. swap two values back, so they’re applied to the text the files had before
 * instead.
 * @param {FileChange[]} changes Changes made by `planMigration()`.
 */
export const rememberSentFiles = (changes) => {
  changes.forEach((change) => {
    const baseText = baseTexts.get(change);

    if (baseText !== undefined) {
      sentFiles.set(change.path, { data: /** @type {string} */ (change.data), baseText });
    }
  });
};

/**
 * Get the text to apply the changes to.
 * @param {string} path File path.
 * @param {string} text Current text of the file.
 * @returns {string} The current text, or the one before if the file has been updated by a save that
 * failed later.
 */
export const getBaseText = (path, text) => {
  const sent = sentFiles.get(path);

  return sent && isSameText(sent.data, text) ? sent.baseText : text;
};
