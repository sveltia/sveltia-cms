import { getIndexFile } from '$lib/services/contents/collection/entries/index-file';

/**
 * @import { InternalCollection, InternalCollectionFile } from '$lib/types/private';
 * @import { CollectionIndexFile, Field } from '$lib/types/public';
 */

/**
 * Get what holds the fields of an entry: the index file if it has fields of its own, or the
 * collection file of a file collection or singleton, or the collection. An index file without
 * fields uses those of its collection. The field groups of the fields, if any, are kept on the same
 * object.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s special index file.
 * @returns {InternalCollection | InternalCollectionFile | CollectionIndexFile} Holder.
 */
export const getFieldHolder = ({ collection, collectionFile, isIndexFile = false }) => {
  const indexFile = isIndexFile ? getIndexFile(collection) : undefined;

  return indexFile?.fields ? indexFile : (collectionFile ?? collection);
};

/**
 * Get the top-level fields of an entry. See {@link getFieldHolder} for where they come from.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s special index file.
 * @returns {Field[]} Fields, or an empty list for a file collection without a file.
 */
export const getEntryFields = (args) =>
  /** @type {{ fields?: Field[] }} */ (getFieldHolder(args)).fields ?? [];
