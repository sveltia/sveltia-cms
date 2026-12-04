import { getPathInfo } from '@sveltia/utils/file';

import { sortItemsByKey } from '$lib/services/common/view';
import { getCommitAuthorName } from '$lib/services/utils/commit-author';

/**
 * @import { Asset, SortingConditions } from '$lib/types/private';
 */

/**
 * Get the value to sort a file by its name. The file extension is excluded to sort numbered files
 * properly, e.g. `hero.png`, `hero-1.png`, `hero-2.png` instead of `hero-1.png`, `hero-2.png`,
 * `hero.png`. Only the extension is removed, so dots in the rest of the name, e.g. `v1.10.png`,
 * still count.
 * @param {string} name File name.
 * @returns {string} Name without the extension.
 */
export const getNameSortValue = (name) => getPathInfo(name).filename;

/**
 * How the assets are sorted by one of the keys offered in the Sort menu.
 * @typedef {object} AssetSortKeyDefinition
 * @property {keyof Asset} prop Asset property to sort by. The key is only offered when every asset
 * has it: a Git backend gives the commit info, and the local backend the modification times.
 * @property {(value: any) => any} [format] Function to turn the property value into the value to
 * sort by.
 * @property {'date'} [type] Value type. A date is sorted as a number, and the sort order labels are
 * worded for it, e.g. “new to old”. Other values are compared as strings.
 */

/**
 * Keys the assets can be sorted by, in the order they appear in the Sort menu.
 * @type {Record<string, AssetSortKeyDefinition>}
 */
export const ASSET_SORT_KEYS = {
  name: { prop: 'name', format: getNameSortValue },
  commit_author: { prop: 'commitAuthor', format: getCommitAuthorName },
  commit_date: { prop: 'commitDate', type: 'date' },
  // A local file has no commit date, but has the time it was last modified on the disk
  last_modified: { prop: 'lastModified', type: 'date' },
};

/**
 * Get the definition of a sort key, if it’s one of {@link ASSET_SORT_KEYS}. An inherited property
 * like `constructor` isn’t mistaken for one.
 * @param {string} key Sorting key.
 * @returns {AssetSortKeyDefinition | undefined} Definition.
 */
const getSortKeyDefinition = (key) =>
  Object.hasOwn(ASSET_SORT_KEYS, key) ? ASSET_SORT_KEYS[key] : undefined;

/**
 * Get an asset’s property value.
 * @param {Asset} asset Asset.
 * @param {string} key Sorting key. One of {@link ASSET_SORT_KEYS} or another property of the asset.
 * @returns {any} Value.
 */
export const getValue = (asset, key) => {
  const definition = getSortKeyDefinition(key);

  if (definition) {
    const { prop, format } = definition;

    return format ? format(asset[prop]) : asset[prop];
  }

  return /** @type {Record<string, any>} */ (asset)[key] ?? '';
};

/**
 * Check if the assets are sorted by strings rather than numbers. For a key that isn’t one of
 * {@link ASSET_SORT_KEYS}, it depends on the type of the first asset’s value.
 * @param {Asset[]} assets Asset list.
 * @param {string} key Sorting key.
 * @returns {boolean} Result.
 */
const isStringKey = (assets, key) => {
  const definition = getSortKeyDefinition(key);

  if (definition) {
    return definition.type !== 'date';
  }

  const type = /** @type {Record<string, any>} */ (assets[0])?.[key]?.constructor || String;

  return type === String;
};

/**
 * Sort the given assets.
 * @param {Asset[]} assets Asset list.
 * @param {SortingConditions} [conditions] Sorting conditions.
 * @returns {Asset[]} Sorted asset list.
 */
export const sortAssets = (assets, { key, order } = {}) => {
  if (!key || !order) {
    return assets;
  }

  const _assets = [...assets];
  const isString = isStringKey(_assets, key);

  sortItemsByKey(
    _assets,
    (a) => {
      const v = getValue(a, key);

      return isString ? (v ?? '') : Number(v ?? 0);
    },
    isString,
    order,
  );

  return _assets;
};
