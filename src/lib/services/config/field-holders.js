import { isObject } from '@sveltia/utils/object';

import { getCollectionHolders } from '$lib/services/config/collection-holders';

/**
 * @import { ConfigParserContext } from '$lib/types/private';
 */

/**
 * Call a function for everything that holds top-level fields in a configuration: each collection,
 * index file, companion file, collection file and singleton, and each field group of theirs, which
 * comes right after its holder, with `isFieldGroup` in the context. The configuration can be as the
 * user wrote it, with its collections and singletons still in collection groups: a list that isn’t
 * one, and an item that isn’t an object, are skipped. A holder doesn’t necessarily have fields,
 * like a file collection or a divider.
 * @param {Record<string, any>} config Configuration.
 * @param {(holder: Record<string, any>, context: ConfigParserContext) => void} callback Function
 * called with the holder, and the context to report a problem in it with.
 */
export const forEachFieldHolder = (config, callback) => {
  /**
   * Call the function for a holder, unless it isn’t an object.
   * @param {any} holder Holder.
   * @param {ConfigParserContext} context Context.
   */
  const visit = (holder, context) => {
    if (isObject(holder)) {
      callback(holder, context);

      if (Array.isArray(holder.field_groups)) {
        holder.field_groups.filter(isObject).forEach((/** @type {any} */ group) => {
          callback(group, { ...context, isFieldGroup: true });
        });
      }
    }
  };

  getCollectionHolders(config).forEach(({ collections, singletons }) => {
    if (Array.isArray(collections)) {
      collections.filter(isObject).forEach((/** @type {any} */ collection) => {
        visit(collection, { collection });
        visit(collection.index_file, { collection, isIndexFile: true });

        if (Array.isArray(collection.companion_files)) {
          collection.companion_files.forEach((/** @type {any} */ companionFile) => {
            visit(companionFile, { collection, companionFile });
          });
        }

        if (Array.isArray(collection.files)) {
          collection.files.forEach((/** @type {any} */ collectionFile) => {
            visit(collectionFile, { collection, collectionFile });
          });
        }
      });
    }

    if (Array.isArray(singletons)) {
      singletons.forEach((/** @type {any} */ collectionFile) => {
        visit(collectionFile, { collectionFile });
      });
    }
  });
};
