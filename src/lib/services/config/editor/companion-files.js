/**
 * Editing the companion files of an entry collection, given with the `companion_files` option, with
 * the configuration editor. The config parser decides what is valid, see
 * `parser/collections/companion-files.js`.
 */

import { getDefaultFields, isValidCollectionName } from '$lib/services/config/editor/collections';
import { checkNewName, getTakenNames } from '$lib/services/config/editor/names';

/**
 * Check whether a collection can have companion files: an entry collection stored in a folder,
 * with neither the `nested` nor the `meta.path` option.
 * @param {Record<string, any>} collection Entry collection.
 * @returns {boolean} Result.
 */
export const canHaveCompanionFiles = ({ folder, file, nested, meta }) =>
  typeof folder === 'string' &&
  typeof file !== 'string' &&
  (nested ?? undefined) === undefined &&
  (meta?.path ?? undefined) === undefined;

/**
 * Check the name of a new companion file of a collection.
 * @param {string} name Name.
 * @param {Record<string, any>} collection Entry collection.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, or `undefined` if the name can be
 * used.
 */
export const checkNewCompanionFileName = (name, collection) =>
  checkNewName(name, {
    takenNames: getTakenNames([
      Array.isArray(collection.companion_files) ? collection.companion_files : [],
    ]),
    isValid: isValidCollectionName,
  });

/**
 * Check whether the path entered for a new companion file has the `{{slug}}` tag it requires.
 * @param {string} path Path, already normalized.
 * @returns {boolean} Result.
 */
export const hasSlugInPath = (path) => path.includes('{{slug}}');

/**
 * Create a companion file.
 * @param {object} args Arguments.
 * @param {string} args.name Name.
 * @param {string} [args.label] Label.
 * @param {string} args.path Path template, relative to the collection folder, without extension.
 * @returns {Record<string, any>} File.
 */
export const createCompanionFile = ({ name, label, path }) => ({
  name,
  ...(label ? { label } : {}),
  path,
  fields: getDefaultFields(),
});

/**
 * Add a companion file to a collection, creating the list if needed.
 * @param {Record<string, any>} collection Entry collection.
 * @param {Record<string, any>} file Companion file.
 * @returns {Record<string, any>} File as added to the list, which is a different object if the
 * collection is a state: its proxy.
 */
export const addCompanionFile = (collection, file) => {
  if (!Array.isArray(collection.companion_files)) {
    collection.companion_files = [];
  }

  collection.companion_files.push(file);

  return collection.companion_files.at(-1);
};

/**
 * Remove a companion file from a collection. Its content files are left in the repository. The
 * option is removed along with its last file, so the collection is as if it never had any.
 * @param {Record<string, any>} collection Entry collection.
 * @param {number} index Index of the file.
 */
export const removeCompanionFile = (collection, index) => {
  if (Array.isArray(collection.companion_files)) {
    collection.companion_files.splice(index, 1);

    if (!collection.companion_files.length) {
      delete collection.companion_files;
    }
  }
};
