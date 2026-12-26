import { isObject } from '@sveltia/utils/object';

import { getItemDisplayName } from '$lib/services/config/editor/collections';
import { addRequiredOptions } from '$lib/services/config/editor/schema';

/**
 * Item of a list whose items the configuration editor edits one at a time: an object with options,
 * or a string standing for the object’s name, like a column of the `table_columns` option.
 * @typedef {string | Record<string, any>} ListItem
 */

/**
 * Check whether the value of the option can be edited: it’s left out, or a list of objects, along
 * with strings if the list takes them.
 * @param {unknown} value Value.
 * @param {boolean} text Whether the items can be strings.
 * @returns {value is ListItem[] | undefined} Result.
 */
export const isItemList = (value, text) =>
  value === undefined ||
  (Array.isArray(value) &&
    value.every((item) => isObject(item) || (text && typeof item === 'string')));

/**
 * Get the name an item is listed under: the string itself, or an object’s label, name or the
 * property naming it.
 * @param {ListItem} item Item.
 * @param {string} [nameKey] Property naming an object.
 * @returns {string | undefined} Name, or `undefined` if there’s none, so the caller can show a
 * placeholder.
 */
export const getListItemName = (item, nameKey) => {
  if (typeof item === 'string') {
    return item || undefined;
  }

  const name = getItemDisplayName(item) ?? (nameKey ? item[nameKey] : undefined);

  return typeof name === 'string' && name ? name : undefined;
};

/**
 * Create an item of a list, with the options its definition requires, empty, except for lists,
 * which are left out until they have an item, so validation reports them. A list that takes
 * strings gets an empty one, as most of them are only names.
 * @param {string} definitionName Name of the definition of the items in the JSON schema.
 * @param {boolean} text Whether the items can be strings.
 * @returns {ListItem} Item.
 */
export const createListItem = (definitionName, text) => {
  if (text) {
    return '';
  }

  /** @type {Record<string, any>} */
  const item = {};

  addRequiredOptions(item, definitionName);

  // An empty list isn’t always reported as an error, e.g. the `values` of a Relation field filter,
  // which would then match no entry, while a missing one is
  return Object.fromEntries(Object.entries(item).filter(([, value]) => !Array.isArray(value)));
};

/**
 * Check whether an item of a list that takes strings can be switched between a string and an
 * object without losing anything: it’s a string, or an object with no option other than its name.
 * @param {ListItem} item Item.
 * @param {string} nameKey Property naming an object.
 * @param {string[]} [stringKeys] Properties a string stands for, if more than the one naming an
 * object.
 * @returns {boolean} Result.
 */
export const canSwitchItem = (item, nameKey, stringKeys = [nameKey]) => {
  if (typeof item === 'string') {
    return true;
  }

  const entries = Object.entries(item);

  // A string stands for the same value in each property, so they all have to be there and equal
  return (
    (stringKeys.length === 1 || entries.length === stringKeys.length) &&
    entries.every(
      ([key, value]) =>
        stringKeys.includes(key) && typeof value === 'string' && value === item[nameKey],
    )
  );
};

/**
 * Turn an item into an object, to give it options, or back into its name.
 * @param {ListItem} item Item, which {@link canSwitchItem} allows to be switched.
 * @param {string} nameKey Property naming an object.
 * @param {boolean} customized Whether the item has options.
 * @param {string[]} [stringKeys] Properties a string stands for, if more than the one naming an
 * object.
 * @returns {ListItem} Item.
 */
export const switchItem = (item, nameKey, customized, stringKeys = [nameKey]) => {
  if (customized) {
    return typeof item === 'string'
      ? Object.fromEntries(stringKeys.map((key) => [key, item]))
      : item;
  }

  return typeof item === 'string' ? item : (item[nameKey] ?? '');
};

/**
 * A value converted between a list and an object holding it, and whether nothing was lost.
 * @typedef {{ value: any, lossless: boolean }} Conversion
 */

/**
 * Check whether the value of an option holds nothing, so it can be discarded.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
export const isEmptyOption = (value) => {
  if (Array.isArray(value)) {
    return !value.length;
  }

  if (isObject(value)) {
    return Object.values(/** @type {object} */ (value)).every(isEmptyOption);
  }

  return value === undefined || value === null || value === '';
};

/**
 * Put a list in an object holding it, like `view_filters` written as `{ filters: [] }`.
 * @param {ListItem[] | undefined} list List.
 * @param {object} args Arguments.
 * @param {string} args.listKey Property of the object holding the list.
 * @param {boolean} args.stringList Whether the object’s list takes strings only, so an object item
 * can only be carried as its name.
 * @param {string} args.nameKey Property naming an object item.
 * @returns {Conversion} Object, and whether every item was carried over whole.
 */
export const toWrappedList = (list, { listKey, stringList, nameKey }) => {
  const items = list ?? [];

  if (!stringList) {
    return { value: { [listKey]: items }, lossless: true };
  }

  const names = items.map((item) => (typeof item === 'string' ? item : item[nameKey]));

  return {
    value: { [listKey]: names.filter((name) => typeof name === 'string' && !!name) },
    lossless: items.every(
      (item) =>
        typeof item === 'string' ||
        (typeof item[nameKey] === 'string' && canSwitchItem(item, nameKey)),
    ),
  };
};

/**
 * Take the list out of an object holding it.
 * @param {Record<string, any>} object Object.
 * @param {object} args Arguments.
 * @param {string} args.listKey Property of the object holding the list.
 * @param {boolean} args.stringList Whether the object’s list is a list of strings.
 * @returns {Conversion} List, or `undefined` if there’s nothing to carry over, and whether the
 * object holds nothing else.
 */
export const fromWrappedList = (object, { listKey, stringList }) => {
  const list = object[listKey] ?? undefined;
  const valid = isItemList(list, stringList);

  return {
    value: valid && list?.length ? list : undefined,
    lossless:
      (valid || isEmptyOption(list)) &&
      Object.entries(object).every(([key, value]) => key === listKey || isEmptyOption(value)),
  };
};
