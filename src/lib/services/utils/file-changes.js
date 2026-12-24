import { getBaseName } from '$lib/services/utils/file';

/**
 * @import {
 * BaseAssetMetadataListItem,
 * BaseEntryTemplateListItem,
 * CommitResults,
 * FileChange,
 * } from '$lib/types/private';
 */

/**
 * Item of a list holding text files that are read along with the entries and assets.
 * @typedef {BaseAssetMetadataListItem | BaseEntryTemplateListItem} TextFileListItem
 */

/**
 * Get the paths of the given files or changes, including those a file is renamed from.
 * @param {{ path: string, previousPath?: string }[]} files Files of a pull request, or changes.
 * @returns {string[]} Paths.
 */
export const getChangedPaths = (files) =>
  files.flatMap(({ path, previousPath }) => (previousPath ? [path, previousPath] : [path]));

/**
 * Create a file list item for a text file.
 * @template {TextFileListItem['type']} T
 * @param {T} type Item type.
 * @param {{ path: string, sha: string, text: string }} file File path, Git object ID and text.
 * @returns {Extract<TextFileListItem, { type: T }>} Item.
 */
export const createTextFileListItem = (type, { path, sha, text }) =>
  /** @type {Extract<TextFileListItem, { type: T }>} */ ({
    path,
    name: getBaseName(path),
    sha,
    size: new Blob([text]).size,
    text,
    type,
  });

/**
 * Apply committed changes to a list of text files.
 * @template {TextFileListItem['type']} T
 * @param {object} args Arguments.
 * @param {T} args.type Type of the items on the list.
 * @param {Extract<TextFileListItem, { type: T }>[]} args.items Current list.
 * @param {(path: string) => boolean} args.isListedPath Function to check whether the file at the
 * given path belongs on the list. Changes to any other files are ignored.
 * @param {FileChange[]} args.changes Committed changes.
 * @param {CommitResults['files']} args.files Committed files, with their new Git object IDs.
 * @returns {Extract<TextFileListItem, { type: T }>[]} Updated list, or the current one as is if
 * none of the changes concern it.
 */
export const applyTextFileChanges = ({ type, items, isListedPath, changes, files }) => {
  const listChanges = changes.filter((change) => getChangedPaths([change]).some(isListedPath));

  if (!listChanges.length) {
    return items;
  }

  const fileMap = new Map(items.map((item) => [item.path, item]));

  listChanges.forEach(({ action, path, previousPath, data }) => {
    if (previousPath) {
      fileMap.delete(previousPath);
    }

    if (action === 'delete') {
      fileMap.delete(path);
    } else if (typeof data === 'string' && isListedPath(path)) {
      fileMap.set(
        path,
        createTextFileListItem(type, { path, sha: files[path]?.sha ?? '', text: data }),
      );
    }
  });

  return [...fileMap.values()];
};
