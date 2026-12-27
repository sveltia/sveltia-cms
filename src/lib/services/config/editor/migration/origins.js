/**
 * Fields have no ID, so a renamed field can’t be told from one that was deleted while another was
 * added. To tell them apart, everything holding or being a field in the configuration read from the
 * file is marked with an ID of its own, which the copy edited by the user keeps.
 *
 * The ID is held by a non-registered symbol property, which is left out by `Object.keys()`,
 * `fast-deep-equal`, the YAML, TOML and JSON serializers and the JSON schema validator, but is kept
 * by object spread, a Svelte `$state` proxy and `cloneConfig()`. So it moves along when a field is
 * reordered, grouped, moved to another field group or extracted to a fieldset. The copies of a
 * fieldset’s fields made when the fieldset is removed share the ID on purpose.
 */

import { isObject } from '@sveltia/utils/object';

import { COLLECTION_LIST_KEYS, getCollectionItems } from '$lib/services/config/collection-holders';

/**
 * Symbol property holding the ID.
 */
const ORIGIN = Symbol('origin');
/**
 * Properties of an object holding fields or variable types, at any depth.
 */
const CHILD_LIST_KEYS = ['fields', 'field_groups', 'types'];

/**
 * Get the ID of a collection, collection file, singleton, field or variable type.
 * @param {any} item Object.
 * @returns {string | undefined} ID, or `undefined` if the object was added since the configuration
 * was read, or if it isn’t an object.
 */
export const getOrigin = (item) => item?.[ORIGIN];

/**
 * Give an object the ID of another one, if it has any.
 * @template {Record<string, any>} T
 * @param {any} from Object to take the ID from.
 * @param {T} to Object to mark.
 * @returns {T} The marked object.
 */
export const copyOrigin = (from, to) => {
  const origin = getOrigin(from);

  if (origin !== undefined) {
    /** @type {any} */ (to)[ORIGIN] = origin;
  }

  return to;
};

/**
 * Mark everything in a configuration that the content migration compares with the edited one: each
 * collection, collection file, companion file, index file, singleton, field and variable type,
 * including those in
 * collection groups, fieldsets and field groups. The configuration is changed in place. The IDs
 * only depend on where things are, so reading the same file again gives the same IDs, which matters
 * as the changes kept when the user leaves the editor are restored over a configuration read anew.
 * @param {Record<string, any>} config Configuration read from the file.
 * @returns {Record<string, any>} The configuration.
 */
export const markOrigins = (config) => {
  let count = 0;

  /**
   * Mark an object, then everything it holds. Anything but an object is left alone.
   * @param {any} item Object.
   */
  const mark = (item) => {
    if (!isObject(item)) {
      return;
    }

    const target = /** @type {Record<string | symbol, any>} */ (item);

    count += 1;
    target[ORIGIN] = `o${count}`;

    CHILD_LIST_KEYS.forEach((key) => {
      if (Array.isArray(target[key])) {
        target[key].forEach(mark);
      }
    });

    mark(target.field);
  };

  COLLECTION_LIST_KEYS.flatMap((listKey) => getCollectionItems(config, listKey)).forEach((item) => {
    mark(item);
    mark(item.index_file);

    [item.files, item.companion_files].forEach((list) => {
      if (Array.isArray(list)) {
        list.forEach(mark);
      }
    });
  });

  if (isObject(config.fieldsets)) {
    Object.values(/** @type {Record<string, any>} */ (config.fieldsets)).forEach((items) => {
      if (Array.isArray(items)) {
        items.forEach(mark);
      }
    });
  }

  return config;
};
