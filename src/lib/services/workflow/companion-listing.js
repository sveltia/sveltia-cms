import { isReadonly } from '$lib/services/config/readonly';
import { getCollection } from '$lib/services/contents/collection';
import { isCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { isEntryEditableAlong } from '$lib/services/contents/entry/editable';

/**
 * @import { Entry, InternalEntryCollection } from '$lib/types/private';
 */

/**
 * Check whether an entry of another collection in a pull request is listed along with the entry the
 * pull request was opened for.
 * @param {string} collectionName Name of the other collection.
 * @param {Entry} [publishedEntry] Published version of the entry, for an existing one.
 * @returns {boolean} Result.
 */
export const isCompanionListable = (collectionName, publishedEntry) => {
  const collection = getCollection(collectionName);

  return (
    // The companion files of an entry are part of it rather than entries of their own
    !isCompanionCollectionName(collectionName) &&
    // The CMS can’t write to any other kind of collection that way
    collection?._type === 'entry' &&
    !isReadonly({ collection }) &&
    (!publishedEntry ||
      isEntryEditableAlong(/** @type {InternalEntryCollection} */ (collection), publishedEntry))
  );
};
