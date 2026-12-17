import { isObject } from '@sveltia/utils/object';

/**
 * @import { ConfigParserContext } from '$lib/types/private';
 */

/**
 * Call a function for everything that holds top-level fields in a configuration: each collection,
 * index file, collection file and singleton. The configuration can be as the user wrote it: a list
 * that isn’t one, and an item that isn’t an object, are skipped. A holder doesn’t necessarily have
 * fields, like a file collection or a divider.
 * @param {Record<string, any>} config Configuration.
 * @param {(holder: Record<string, any>, context: ConfigParserContext) => void} callback Function
 * called with the holder, and the context to report a problem in it with.
 */
export const forEachFieldHolder = ({ collections, singletons }, callback) => {
  /**
   * Call the function for a holder, unless it isn’t an object.
   * @param {any} holder Holder.
   * @param {ConfigParserContext} context Context.
   */
  const visit = (holder, context) => {
    if (isObject(holder)) {
      callback(holder, context);
    }
  };

  if (Array.isArray(collections)) {
    collections.filter(isObject).forEach((collection) => {
      visit(collection, { collection });
      visit(collection.index_file, { collection, isIndexFile: true });

      if (Array.isArray(collection.files)) {
        collection.files.forEach((/** @type {any} */ collectionFile) => {
          visit(collectionFile, { collection, collectionFile });
        });
      }
    });
  }

  if (Array.isArray(singletons)) {
    singletons.forEach((collectionFile) => {
      visit(collectionFile, { collectionFile });
    });
  }
};
