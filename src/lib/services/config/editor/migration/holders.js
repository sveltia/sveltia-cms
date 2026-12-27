/**
 * The objects of a configuration that have fields of their own, which the content migration
 * compares one by one.
 */

import { isObject } from '@sveltia/utils/object';

import { getCollectionItems } from '$lib/services/config/collection-holders';
import { getOrigin } from '$lib/services/config/editor/migration/origins';
import { getCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';

/**
 * @typedef {object} FieldHolder
 * @property {string | undefined} key ID, the same in the original and the edited configuration.
 * `undefined` for something added since the configuration was read.
 * @property {string} collectionName Collection name. For a companion file, the internal name of the
 * collection standing for it, which must never be shown or saved, see `companion-names.js`.
 * @property {string} [fileName] Name of the collection file or singleton.
 * @property {boolean} isIndexFile Whether it’s the index file of a collection.
 * @property {Record<string, any>} collection Collection, or `{ name: '_singletons' }`. For a
 * companion file, its own file options under the internal name.
 * @property {Record<string, any>} holder Object holding the fields.
 */

/**
 * Check whether an index file has fields of its own.
 * @param {any} indexFile The `index_file` option.
 * @returns {boolean} Result.
 */
export const hasOwnFields = (indexFile) =>
  isObject(indexFile) &&
  ['fields', 'field_groups'].some((key) => Array.isArray(/** @type {any} */ (indexFile)[key]));

/**
 * Get the holder of the fields of each entry collection, companion file, collection file, singleton
 * and index file, including those in collection groups.
 * @param {Record<string, any>} config Configuration.
 * @param {object} [args] Arguments.
 * @param {boolean} [args.sharedIndex] Whether to list an index file without fields of its own, with
 * the collection as its holder.
 * @returns {FieldHolder[]} Holders.
 */
export const getHolders = (config, { sharedIndex = false } = {}) => {
  /** @type {FieldHolder[]} */
  const holders = [];

  /**
   * Add a holder.
   * @param {Omit<FieldHolder, 'key' | 'isIndexFile'> & { origin: string | undefined, isIndexFile?:
   * boolean }} args Arguments.
   */
  const add = ({ origin, isIndexFile = false, ...args }) => {
    const key = origin !== undefined && isIndexFile ? `${origin}:index` : origin;

    holders.push({ ...args, isIndexFile, key });
  };

  /**
   * Get the objects with a name in a list.
   * @param {any[]} list List.
   * @returns {Record<string, any>[]} Objects.
   */
  const named = (list) => list.filter((item) => isObject(item) && typeof item.name === 'string');

  named(getCollectionItems(config, 'collections')).forEach((collection) => {
    const { name: collectionName, files, index_file: indexFile } = collection;
    const origin = getOrigin(collection);

    if (Array.isArray(files)) {
      named(files).forEach((file) => {
        add({
          origin: getOrigin(file),
          collectionName,
          fileName: file.name,
          collection,
          holder: file,
        });
      });

      return;
    }

    add({ origin, collectionName, collection, holder: collection });

    const { folder, companion_files: companionFiles } = collection;

    // The parser doesn’t take companion files for a collection stored in one file
    if (typeof folder === 'string' && Array.isArray(companionFiles)) {
      named(companionFiles).forEach((file) => {
        const name = getCompanionCollectionName(collectionName, file.name);
        // A companion file doesn’t take the file options of its collection
        const { extension, format, body_field: bodyField } = file;

        add({
          origin: getOrigin(file),
          collectionName: name,
          collection: { name, extension, format, body_field: bodyField },
          holder: file,
        });
      });
    }

    if (hasOwnFields(indexFile)) {
      add({ origin, collectionName, collection, holder: indexFile, isIndexFile: true });
    } else if (sharedIndex && indexFile) {
      add({ origin, collectionName, collection, holder: collection, isIndexFile: true });
    }
  });

  named(getCollectionItems(config, 'singletons')).forEach((file) => {
    add({
      origin: getOrigin(file),
      collectionName: SINGLETONS_COLLECTION_NAME,
      fileName: file.name,
      collection: { name: SINGLETONS_COLLECTION_NAME },
      holder: file,
    });
  });

  return holders;
};
