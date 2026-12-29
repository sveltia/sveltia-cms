/**
 * Compare the data a value is read from with the data it’s written back as, to tell whether
 * anything would be lost.
 */

import { isObject } from '@sveltia/utils/object';

import { isBlank } from '$lib/services/contents/fields/rich-text/instances/lost-values';

/**
 * Get the items of a list as saved in the new file, which can be a map of the items by one of their
 * values, with the `map_key_field` option of a List field, or an only item, e.g. of an Image field
 * that no longer accepts more than one.
 * @param {any} value Value in the new file.
 * @returns {any[]} Items.
 */
const getSavedItems = (value) => {
  if (Array.isArray(value)) {
    return value;
  }

  return isObject(value) && Object.values(value).every((item) => isObject(item))
    ? Object.values(value)
    : [value];
};

/**
 * Check whether a list anywhere in a value has fewer items in the new file, e.g. because two items
 * have the same key in a map.
 * @param {any} original Value in the old file.
 * @param {any} updated Value in the new file. One that is blank is not looked into, as a property
 * that’s gone is reported on its own.
 * @returns {boolean} Result.
 */
const losesItems = (original, updated) => {
  if (isBlank(updated)) {
    return false;
  }

  if (Array.isArray(original)) {
    const items = original.filter((item) => !isBlank(item));
    const savedItems = getSavedItems(updated);

    return (
      savedItems.length < items.length ||
      // The items of a map may be in another order
      items.some((item) => savedItems.every((savedItem) => losesItems(item, savedItem)))
    );
  }

  return (
    isObject(original) &&
    Object.entries(original).some(([key, value]) => losesItems(value, updated[key]))
  );
};

/**
 * List the top-level properties of the parsed old file that hold something but are missing in the
 * new one, or hold a list that has lost some of its items. A file that is an array, like one
 * storing all the entries of a collection, is compared item by item. An array saved as something
 * else, like a top-level list given the `map_key_field` option, is a change of format, which is
 * what a re-save is for, as long as every item is there.
 * @param {any} original Parsed old file.
 * @param {any} updated Parsed new file.
 * @returns {string[]} Property names.
 */
export const listLostKeys = (original, updated) => {
  if (Array.isArray(original)) {
    if (Array.isArray(updated)) {
      return original.flatMap((item, index) => listLostKeys(item, updated[index]));
    }

    return losesItems(original, updated) ? ['list items'] : [];
  }

  if (!isObject(original)) {
    return [];
  }

  return Object.entries(original)
    .filter(
      ([key, value]) =>
        !isBlank(value) && (isBlank(updated?.[key]) || losesItems(value, updated[key])),
    )
    .map(([key]) => key);
};
