import { isObject } from '@sveltia/utils/object';

/**
 * List of the configuration holding collections: `collections`, which holds entry and file
 * collections, or `singletons`. Both can hold dividers.
 * @typedef {'collections' | 'singletons'} CollectionListKey
 */

/**
 * Lists the root and each collection group can hold.
 * @type {CollectionListKey[]}
 */
export const COLLECTION_LIST_KEYS = ['collections', 'singletons'];

/**
 * Get the collection groups of a configuration as written, leaving out what isn’t an object, which
 * the JSON schema reports. They’re gone from one that has been through `checkConfig()`.
 * @param {Record<string, any>} config Configuration.
 * @returns {Record<string, any>[]} Groups.
 */
export const getCollectionGroups = (config) =>
  Array.isArray(config.collection_groups) ? config.collection_groups.filter(isObject) : [];

/**
 * Get everything that can hold `collections` and `singletons` lists: the configuration itself and
 * each of its collection groups. The lists may be missing, or not be lists.
 * @param {Record<string, any>} config Configuration.
 * @returns {Record<string, any>[]} Holders.
 */
export const getCollectionHolders = (config) => [config, ...getCollectionGroups(config)];

/**
 * Get the items of a list in a configuration as written, including those in its collection groups,
 * which come after the root items. A list that isn’t one, and an item that isn’t an object, are
 * skipped.
 * @param {Record<string, any>} config Configuration.
 * @param {CollectionListKey} listKey List.
 * @returns {Record<string, any>[]} Collections or singletons, and dividers.
 */
export const getCollectionItems = (config, listKey) =>
  getCollectionHolders(config).flatMap(({ [listKey]: list }) =>
    Array.isArray(list) ? list.filter(isObject) : [],
  );
