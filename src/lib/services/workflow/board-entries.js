/*
 * The unpublished entries the user can see. This is in the main bundle, as the review count and the
 * notifications in the toolbar are told by it, while the rest of the board is in the `workflow`
 * chunk.
 */

import { isHiddenSingleton } from '$lib/services/contents/collection/admin-singletons';
import { getCollectionFile } from '$lib/services/contents/collection/files';

/**
 * @import { UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Get the unpublished entries to show on the board, which leaves out the files hidden from the
 * user, that is, the singletons with the `admin` option.
 * @param {UnpublishedEntry[]} entries Unpublished entries.
 * @returns {UnpublishedEntry[]} Entries.
 */
export const getBoardEntries = (entries) =>
  entries.filter(({ workflow: { collectionName, fileName } }) => {
    const file = fileName ? getCollectionFile(collectionName, fileName) : undefined;

    return !isHiddenSingleton(collectionName, file);
  });
