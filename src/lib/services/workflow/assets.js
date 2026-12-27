import { findEntriesByAssets } from '$lib/services/assets/references';
import { getWorkflowFileEntries } from '$lib/services/workflow/predicates';

/**
 * @import { Asset, CompanionEntry, Entry, UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Get the version of the given asset that belongs with the given entry. An asset committed to a
 * workflow branch only exists on that branch, so it’s only the entry of that branch that can use
 * it: any other entry gets the published version it shadows, if there’s one. Otherwise a file that
 * someone pushed to one pull request would be copied into another entry’s commit — when the entry
 * is moved or duplicated — without having been reviewed.
 * @param {Asset | undefined} asset Asset from the asset list.
 * @param {Entry | undefined} entry Entry using the asset, published or not.
 * @returns {Asset | undefined} Asset, or `undefined` if the entry has no version of it.
 */
export const getEntryAssetVersion = (asset, entry) => {
  const branch = asset?.workflow?.branch;

  if (
    !branch ||
    branch === /** @type {UnpublishedEntry | undefined} */ (entry)?.workflow?.pullRequest.branch
  ) {
    return asset;
  }

  return /** @type {Asset} */ (asset).workflow?.replacedAsset;
};

/**
 * Get those of the given asset paths that the given entry uses, in a media field or as a media URL
 * in a Markdown or RichText field, the way the editor resolves them to display the files. So do the
 * companion files of an unpublished entry that its pull request holds, and the new entries created
 * or edited from a Relation field of the entry, which are committed along with it.
 * @param {Entry} entry Entry, published or not.
 * @param {CompanionEntry[]} companions Entries of other collections committed along with it.
 * @param {string[]} paths Asset paths.
 * @returns {Set<string>} Paths used.
 */
export const getUsedAssetPaths = (entry, companions, paths) => {
  if (!paths.length) {
    return new Set();
  }

  const results = findEntriesByAssets(
    paths.map((path) => ({ asset: /** @type {Asset} */ ({ path }) })),
    {
      entries: [
        entry,
        ...getWorkflowFileEntries(entry),
        ...companions.map(({ entry: companion }) => companion),
      ],
    },
  );

  return new Set(paths.filter((_path, index) => results[index].length));
};
