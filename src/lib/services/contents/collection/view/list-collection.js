import { selectedCollection } from '$lib/services/contents/collection';
import { nestedFilterPath } from '$lib/services/contents/collection/nested';
import { getFolderView } from '$lib/services/contents/collection/nested/folder-options';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import { InternalCollection } from '$lib/types/private';
 */

/**
 * View of the folder being browsed in the selected collection.
 */
const folderView = createDerivedState(() => {
  const { current: collection } = selectedCollection;
  const { current: dirPath } = nestedFilterPath;

  return collection ? getFolderView(collection, dirPath) : undefined;
});

/**
 * The selected collection as it applies to the entry list: with the options of the folder being
 * browsed, in a collection with nested entries. Use it for the list view options; anything else,
 * such as permissions, goes by `selectedCollection`.
 * @type {{ readonly current: InternalCollection | undefined }}
 */
export const listCollection = createDerivedState(() => folderView.current?.collection);

/**
 * Key the view settings of the entry list are saved under: the collection name, followed by the
 * folder view key if the folder being browsed has its own options. The separator is a null
 * character, which no collection name has.
 * @type {{ readonly current: string | undefined }}
 */
export const listViewKey = createDerivedState(() => {
  const { collection, key } = folderView.current ?? {};

  return key ? `${collection.name}\u0000${key}` : collection?.name;
});
