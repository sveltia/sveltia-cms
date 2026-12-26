import { isAssetInFolder } from '$lib/services/assets';
import { getAssetSearchContext, getAssetSearchText } from '$lib/services/assets/search-text';
import { publishedAssets } from '$lib/services/assets/state';
import { searchTerms } from '$lib/services/search';
import { selectedSearchScopeOption } from '$lib/services/search/scope';
import { getNormalizedValueCache, hasAllMatches, tokenize } from '$lib/services/search/util';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import { Asset, AssetFolderInfo } from '$lib/types/private';
 */

/**
 * Search assets based on the given search terms. The terms are split into words, and an asset is
 * listed when its name, metadata and the text next to it in entries, such as a caption, contain all
 * of them in any order, so the query “annual report cover” matches a file named
 * `annual-report-cover-photo.png`, and “barn ana lima” one whose credit names the photographer Ana
 * Lima. Its tags are matched too. This is the same rule as the asset picker dialog applies.
 * @param {object} args Arguments.
 * @param {Asset[]} args.assets All assets to search in.
 * @param {string} args.terms Search terms.
 * @param {AssetFolderInfo} [args.folder] Only asset folder to search, including its subfolders.
 * @returns {Asset[]} Search results.
 */
export const searchAssets = ({ assets, terms, folder = undefined }) => {
  const tokens = tokenize(terms);

  if (!assets.length || !tokens.length) {
    return [];
  }

  // The configuration of the metadata text is taken once for the whole search
  const context = getAssetSearchContext();

  // Each asset’s normalized name is kept for later searches, as long as the asset object is around,
  // so a keystroke doesn’t normalize every name in the library again
  return assets.filter(
    (asset) =>
      (!folder || isAssetInFolder(asset, folder)) &&
      hasAllMatches({
        value: getAssetSearchText(asset, asset.name, context),
        tokens,
        normalizedValueCache: getNormalizedValueCache(asset),
      }),
  );
};

/**
 * Hold asset search results for the current search terms.
 */
export const assetSearchResults = createDerivedState(() =>
  searchAssets({
    assets: publishedAssets.current,
    terms: searchTerms.current,
    folder: selectedSearchScopeOption.current?.scope.folder,
  }),
);
