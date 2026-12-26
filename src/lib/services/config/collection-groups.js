import { isObject } from '@sveltia/utils/object';

import { forEachNamedItem } from '$lib/services/config/parser/utils/named-items';

/**
 * @import { CollectionGroupInfo, ConfigParserCollectors } from '$lib/types/private';
 * @import { CmsConfig, CollectionGroup } from '$lib/types/public';
 */

/**
 * Options a collection group holds, which are lists of the same name at the root.
 */
const LIST_KEYS = /** @type {const} */ (['collections', 'singletons']);

/**
 * Move the collections and singletons of the collection groups in a configuration to the root
 * `collections` and `singletons` options, in place, so everything that reads the configuration
 * finds them there, and keep the groups themselves, without their items, as `_collectionGroups`.
 * The root items come first, then those of each group in order, each copied and marked with the
 * name of its group as `_group`. A group with a missing, invalid or duplicate name is reported and
 * left out along with its items. It has to be called before the empty values are removed, so it
 * skips what isn’t a list or an object, which the JSON schema has reported.
 * @param {CmsConfig} cmsConfig Configuration. It must be a copy of the one given by the user.
 * @param {ConfigParserCollectors} [collectors] Collectors. If omitted, errors aren’t reported.
 */
export const flattenCollectionGroups = (cmsConfig, collectors) => {
  const config = /** @type {Record<string, any>} */ (cmsConfig);

  // The schema allows a root option starting with `_`, so it may be set by the user
  delete config._collectionGroups;

  if (!('collection_groups' in config)) {
    return;
  }

  const { collection_groups: groups } = config;

  delete config.collection_groups;

  // Anything but a list has been reported against the JSON schema
  if (!Array.isArray(groups)) {
    return;
  }

  const reporter =
    collectors ??
    /** @type {ConfigParserCollectors} */ ({ errors: new Set(), warnings: new Set() });

  /** @type {CollectionGroupInfo[]} */
  const groupInfos = [];
  /**
   * New lists, only for the options that a group has, so no empty list is made up otherwise.
   * @type {{ collections?: any[], singletons?: any[] }}
   */
  const lists = {};

  forEachNamedItem(
    { items: groups, strKeyBase: 'collection_group_name', collectors: reporter },
    () => ({}),
    (/** @type {CollectionGroup} */ group) => {
      const { name, label } = group;

      groupInfos.push({ name, label: label || name });

      LIST_KEYS.forEach((key) => {
        const items = /** @type {any} */ (group)[key];

        if (!Array.isArray(items)) {
          return;
        }

        lists[key] ??= Array.isArray(config[key]) ? [...config[key]] : [];

        // An item is copied before it’s marked, as a YAML alias can share it with another list
        lists[key].push(
          ...items.map((item) => (isObject(item) ? { ...item, _group: name } : item)),
        );
      });
    },
  );

  Object.assign(config, lists);
  config._collectionGroups = groupInfos;
};
