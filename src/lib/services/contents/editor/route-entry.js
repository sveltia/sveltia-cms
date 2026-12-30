import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import {
  getForkUnpublishedEntry,
  getRenamedUnpublishedEntry,
  getUnpublishedEntry,
} from '$lib/services/workflow';

/**
 * @import { Entry, UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Find the unpublished entry an editor route addresses, which the editor opens in place of the
 * published version. A route naming a pull request is for an entry a contributor has opened from
 * their fork, which is only reached from the Editorial Workflow board. Nothing stands in for that
 * entry when it can’t be found, e.g. once the pull request has been closed: the published
 * version, or the maintainers’ own pull request, isn’t what the link was for, and editing it by
 * mistake could mix the two up.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.subPath Entry sub path, or collection file name.
 * @param {number} [args.pullRequestNumber] Pull request number given in the route.
 * @returns {{ unpublishedEntry: UnpublishedEntry | undefined, missing: boolean }} Unpublished
 * entry, if any, and whether the entry the route names is missing.
 */
export const findRouteUnpublishedEntry = ({ collectionName, subPath, pullRequestNumber }) => {
  if (pullRequestNumber === undefined) {
    return { unpublishedEntry: getUnpublishedEntry({ collectionName, subPath }), missing: false };
  }

  const unpublishedEntry = getForkUnpublishedEntry({
    collectionName,
    subPath,
    number: pullRequestNumber,
  });

  return { unpublishedEntry, missing: !unpublishedEntry };
};

/**
 * Find the entry an editor route of an entry collection addresses: the unpublished version if there
 * is one, or the published version otherwise. A route to a published entry that a pull request has
 * renamed or moved, e.g. a bookmark of its old URL, addresses the pending version, so that saving
 * it doesn’t open a second pull request. An unpublished entry at the sub path itself wins over
 * that. See {@link findRouteUnpublishedEntry}.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.subPath Entry sub path.
 * @param {number} [args.pullRequestNumber] Pull request number given in the route.
 * @returns {Entry | undefined} Entry, or `undefined` if there’s none.
 */
export const findRouteEntry = ({ collectionName, subPath, pullRequestNumber }) => {
  const { unpublishedEntry, missing } = findRouteUnpublishedEntry({
    collectionName,
    subPath,
    pullRequestNumber,
  });

  if (unpublishedEntry || missing) {
    return unpublishedEntry;
  }

  // Not `listedEntries`, which a collection with nested entries limits to the folder being browsed,
  // while an entry can also be opened with a deep link
  const published = getEntriesByCollection(collectionName).find(
    (entry) => entry.subPath === subPath,
  );

  return published
    ? (getRenamedUnpublishedEntry({ collectionName, entry: published }) ?? published)
    : undefined;
};
