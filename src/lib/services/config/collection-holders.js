import { isObject } from '@sveltia/utils/object';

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
