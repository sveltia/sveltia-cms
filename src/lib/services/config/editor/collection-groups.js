/**
 * The collection groups of the configuration edited by the configuration editor, which edits the
 * configuration as written: the groups aren’t flattened into the root `collections` and
 * `singletons` lists there, unlike in the configuration the CMS uses.
 */

import { getCollectionGroups, getCollectionHolders } from '$lib/services/config/collection-holders';
import { checkNewName, getTakenNames } from '$lib/services/config/editor/names';
import { isValidName } from '$lib/services/config/parser/utils/validator';

/**
 * @import { CollectionListKey } from '$lib/services/config/editor/collections';
 */

/**
 * Where an item of the collection list is: in a list of the root or of a group, or, for a group
 * itself, in the list of groups.
 * @typedef {{
 * isGroup: false, holder: Record<string, any>, listKey: CollectionListKey,
 * list: any[], index: number
 * } | { isGroup: true, list: any[], index: number }} CollectionLocation
 */

/**
 * Lists the root and each group can hold.
 * @type {CollectionListKey[]}
 */
export const COLLECTION_LIST_KEYS = ['collections', 'singletons'];

/**
 * Find where an item of the collection list, or a collection group, is.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} item Collection, singleton, divider or group.
 * @returns {CollectionLocation | undefined} Location, or `undefined` if it’s not there.
 */
export const findCollectionLocation = (config, item) => {
  if (getCollectionGroups(config).includes(item)) {
    const list = /** @type {any[]} */ (config.collection_groups);

    return { isGroup: true, list, index: list.indexOf(item) };
  }

  /** @type {CollectionLocation | undefined} */
  let location;

  getCollectionHolders(config).some((holder) =>
    COLLECTION_LIST_KEYS.some((listKey) => {
      const list = holder[listKey];
      const index = Array.isArray(list) ? list.indexOf(item) : -1;

      if (index === -1) {
        return false;
      }

      location = { isGroup: false, holder, listKey, list, index };

      return true;
    }),
  );

  return location;
};

/**
 * Get the object a new collection, singleton or divider is added to: the selected group, the group
 * holding the selected item, or the configuration itself.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any> | undefined} selected Selected item or group.
 * @returns {Record<string, any>} Group, or the configuration.
 */
export const getCollectionAddTarget = (config, selected) => {
  const location = selected ? findCollectionLocation(config, selected) : undefined;

  if (!location) {
    return config;
  }

  return location.isGroup ? /** @type {Record<string, any>} */ (selected) : location.holder;
};

/**
 * Delete a list that’s been emptied, so no empty list is left in the file. The root `collections`
 * list is kept without groups, as the CMS then requires it.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} holder Configuration or group holding the list.
 * @param {CollectionListKey} listKey List.
 */
export const dropEmptyCollectionList = (config, holder, listKey) => {
  const list = holder[listKey];

  if (!Array.isArray(list) || list.length) {
    return;
  }

  if (holder !== config || listKey === 'singletons' || getCollectionGroups(config).length) {
    delete holder[listKey];
  }
};

/**
 * Check the name of a new collection group, which has to be unique among the groups.
 * @param {string} name Name.
 * @param {Record<string, any>} config Configuration.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, or `undefined` if the name can be
 * used.
 */
export const checkNewCollectionGroupName = (name, config) =>
  checkNewName(name, {
    takenNames: getTakenNames([getCollectionGroups(config)]),
    isValid: isValidName,
  });

/**
 * Add a collection group to the end of the list of groups, creating the list if needed.
 * @param {Record<string, any>} config Configuration.
 * @param {{ name: string, label?: string }} group Name and label of the group.
 * @returns {Record<string, any>} Group, as added to the list.
 */
export const addCollectionGroup = (config, { name, label }) => {
  if (!Array.isArray(config.collection_groups)) {
    config.collection_groups = [];
  }

  config.collection_groups.push({ name, ...(label ? { label } : {}) });

  return config.collection_groups.at(-1);
};

/**
 * Remove a collection group along with everything in it. The content files are left in the
 * repository.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} group Group.
 */
export const removeCollectionGroup = (config, group) => {
  const index = Array.isArray(config.collection_groups)
    ? config.collection_groups.indexOf(group)
    : -1;

  if (index === -1) {
    return;
  }

  config.collection_groups.splice(index, 1);

  if (!config.collection_groups.length) {
    delete config.collection_groups;

    // The CMS requires a list of collections or singletons once there’s no group
    if (!config.collections && !config.singletons) {
      config.collections = [];
    }
  }
};

/**
 * Add items to the end of a root list or a group’s list, creating the list if needed.
 * @param {Record<string, any>} holder Configuration or group.
 * @param {CollectionListKey} listKey List.
 * @param {any[]} items Items.
 */
const appendItems = (holder, listKey, items) => {
  if (!Array.isArray(holder[listKey])) {
    holder[listKey] = [];
  }

  holder[listKey].push(...items);
};

/**
 * Move the items of a collection group to the root lists, after the ones there, keeping their
 * order, and remove the group.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} group Group.
 */
export const ungroupCollectionGroup = (config, group) => {
  COLLECTION_LIST_KEYS.forEach((listKey) => {
    const items = group[listKey];

    if (Array.isArray(items) && items.length) {
      appendItems(config, listKey, [...items]);
    }
  });

  removeCollectionGroup(config, group);
};

/**
 * Move a collection, singleton or divider to the end of the same list of another group, or of the
 * root.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} item Item.
 * @param {Record<string, any>} [group] Group to move it to. Default: the root.
 */
export const moveCollectionItemToGroup = (config, item, group) => {
  const location = findCollectionLocation(config, item);
  const target = group ?? config;

  if (!location || location.isGroup || location.holder === target) {
    return;
  }

  const { holder, listKey, index } = location;

  appendItems(target, listKey, [item]);
  holder[listKey].splice(index, 1);
  dropEmptyCollectionList(config, holder, listKey);
};
