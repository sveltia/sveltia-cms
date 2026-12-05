/**
 * @import { LocatedConfigFile } from '$lib/services/config/editor/locator';
 */

/**
 * Changes made to the configuration and not saved yet, kept when the user leaves the editor, e.g.
 * for another section of the Administration page, so they’re there when the user comes back. They
 * only last as long as the page: the browser asks before a page with changes is closed.
 * @type {{ path: string, text: string, config: Record<string, any> } | undefined}
 */
let keptDraft;

/**
 * Keep the changes made to a configuration file, or forget them.
 * @param {LocatedConfigFile} file File being edited.
 * @param {Record<string, any> | undefined} config Configuration with the changes, or `undefined` if
 * there are none.
 */
export const keepDraft = ({ path, text }, config) => {
  keptDraft = config ? { path, text, config } : undefined;
};

/**
 * Get the changes kept for a configuration file.
 * @param {LocatedConfigFile} file File to edit.
 * @returns {Record<string, any> | undefined} Configuration with the changes, or `undefined` if none
 * were kept for the file, or the file has changed since, which they would overwrite.
 */
export const getKeptDraft = ({ path, text }) =>
  keptDraft?.path === path && keptDraft.text === text ? keptDraft.config : undefined;
