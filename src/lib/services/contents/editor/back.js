import { goBack } from '$lib/services/app/navigation';
import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { adminSingletonOpen } from '$lib/services/contents/collection/admin-singletons';
import { hasNestedEntries, nestedFilterPath } from '$lib/services/contents/collection/nested';
import { getEntryEditorBackTarget } from '$lib/services/contents/editor/route';

/**
 * Close the Content Editor by going back to the previous page, or the page given by
 * `getEntryEditorBackTarget()`: the folder being browsed for a collection with nested entries, so
 * the user lands where they opened the entry from.
 * @param {string | undefined} draftCollectionName Name of the entry’s collection, or `undefined` if
 * there is no draft, e.g. while it’s being loaded, in which case it’s the selected collection.
 */
export const goBackFromEntryEditor = (draftCollectionName) => {
  const collectionName = draftCollectionName ?? selectedCollection.current?.name;
  const collection = collectionName ? getCollection(collectionName) : undefined;
  const dirPath = collection && hasNestedEntries(collection) ? nestedFilterPath.current : '';

  const { path, returnTo } = getEntryEditorBackTarget({
    collectionName,
    dirPath,
    isAdminFile: adminSingletonOpen.current,
  });

  goBack(path, { returnTo });
};
