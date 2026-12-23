import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile, getCollectionFileLabel } from '$lib/services/contents/collection/files';
import { getEntrySummary } from '$lib/services/contents/entry/summary';

/**
 * @import { UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Get the label naming the given unpublished entry, e.g. its title, or the label of the collection
 * file it stands for.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {string} Label, or the entry slug if its collection has been removed from the
 * configuration since the entry was saved.
 */
export const getUnpublishedEntryLabel = (entry) => {
  const { collectionName, fileName } = entry.workflow;
  const collection = getCollection(collectionName);

  if (!collection) {
    return entry.slug;
  }

  const collectionFile = fileName ? getCollectionFile(collection, fileName) : undefined;

  return collectionFile
    ? getCollectionFileLabel(collectionFile)
    : getEntrySummary(collection, entry);
};
