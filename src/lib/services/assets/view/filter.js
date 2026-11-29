import { getAssetKind } from '$lib/services/assets/kinds';
import { filterUnusedAssets } from '$lib/services/assets/view/unused';
import { matchesFilter } from '$lib/services/common/view';
import { getRegex } from '$lib/services/utils/regex';

/**
 * @import { Asset, FilteringConditions } from '$lib/types/private';
 */

/**
 * Filter the given assets with the given conditions.
 * @param {Asset[]} assets Asset list.
 * @param {FilteringConditions} [conditions] Filtering conditions.
 * @returns {Asset[]} Filtered asset list.
 */
const filterAssetsByConditions = (assets, { field, pattern } = { field: '', pattern: '' }) => {
  if (!field) {
    return assets;
  }

  if (field === 'fileType') {
    return assets.filter(({ path }) => getAssetKind(path) === pattern);
  }

  const regex = getRegex(pattern);

  return assets.filter((asset) => {
    const value = /** @type {Record<string, any>} */ (asset)[field];

    return matchesFilter(value, pattern, regex);
  });
};

/**
 * Filter the given assets.
 * @param {Asset[]} assets Asset list.
 * @param {FilteringConditions} [conditions] Filtering conditions.
 * @param {object} [options] Options.
 * @param {boolean} [options.unused] Whether to only keep the assets no entry uses. They’re picked
 * out after the other conditions are applied, as looking up how assets are used costs the most.
 * @returns {Asset[]} Filtered asset list.
 */
export const filterAssets = (assets, conditions, { unused = false } = {}) => {
  const filtered = filterAssetsByConditions(assets, conditions);

  return unused ? filterUnusedAssets(filtered) : filtered;
};
