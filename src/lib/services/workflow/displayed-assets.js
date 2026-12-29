import { getAssetReferences } from '$lib/services/assets/references';
import { getWorkflowFileEntries } from '$lib/services/workflow/predicates';
import { isSuitableAsset } from '$lib/services/workflow/publishable-assets';

/**
 * @import { Asset, CompanionEntry, Entry } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Get those of the given asset paths that the given entry, or an entry committed along with it,
 * displays in a field the file suits by the given test. A reference in a comment or code doesn’t
 * count, as nobody reviewing the entry would see it.
 * @param {Entry} entry Entry being published.
 * @param {CompanionEntry[]} companions Entries of other collections committed along with it.
 * @param {string[]} paths Asset paths.
 * @param {(field: Field, path: string) => boolean} [test] Function to check whether a file suits
 * the field displaying it. Any field does by default.
 * @returns {Promise<Set<string>>} Paths found.
 */
export const getDisplayedAssetPaths = async (entry, companions, paths, test = () => true) => {
  if (!paths.length) {
    return new Set();
  }

  const references = await getAssetReferences(
    paths.map((path) => ({ asset: /** @type {Asset} */ ({ path }) })),
    {
      entries: [
        entry,
        ...getWorkflowFileEntries(entry),
        ...companions.map(({ entry: companion }) => companion),
      ],
      displayedOnly: true,
    },
  );

  return new Set(
    references.flatMap(({ targetIndexes, fieldConfig }) =>
      targetIndexes.map((index) => paths[index]).filter((path) => test(fieldConfig, path)),
    ),
  );
};

/**
 * Get those of the given asset paths that can be published along with the given entry, because the
 * entry, or an entry committed along with it, displays the file in a field its type suits. This is
 * stricter than `getUsedAssetPaths()`, which counts any reference.
 * @param {Entry} entry Entry being published.
 * @param {CompanionEntry[]} companions Entries of other collections committed along with it.
 * @param {string[]} paths Asset paths.
 * @returns {Promise<Set<string>>} Paths that can be published.
 */
export const getPublishableAssetPaths = (entry, companions, paths) =>
  getDisplayedAssetPaths(entry, companions, paths, isSuitableAsset);
