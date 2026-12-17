import { isObject } from '@sveltia/utils/object';

import { getItemPropertyName } from '$lib/services/config/image-fields';

/**
 * Item of the option listing the properties of an image: the `fields` option of an Image field, or
 * the `image_fields` option of a RichText or Markdown field. It’s the name of a property, or an
 * object to give it options.
 * @typedef {string | Record<string, any>} PropertyItem
 */

/**
 * Property an image can’t do without, which every list has to have.
 */
const REQUIRED_PROPERTY = 'src';

/**
 * Check whether the value of the option can be edited: it’s left out, or a list of names and
 * objects.
 * @param {unknown} value Value.
 * @returns {value is PropertyItem[] | undefined} Result.
 */
export const isPropertyList = (value) =>
  value === undefined ||
  (Array.isArray(value) && value.every((item) => typeof item === 'string' || isObject(item)));

/**
 * Get the property an item is for. An object can save it under another name.
 * @param {PropertyItem} item Item.
 * @returns {string} Property name, or an empty string if the object has neither.
 */
export const getItemProperty = (item) =>
  /** @type {string | undefined} */ (getItemPropertyName(item)) ?? '';

/**
 * Get the name an item is listed under, which is what it’s saved under.
 * @param {PropertyItem} item Item.
 * @returns {string} Name, or that of the property while the object has none.
 */
export const getItemName = (item) =>
  typeof item === 'string' ? item : item.name || getItemProperty(item);

/**
 * Get the properties that can be added to a list, which can have each only once.
 * @param {PropertyItem[]} items List.
 * @param {string[]} properties All the properties.
 * @returns {string[]} Properties not in the list.
 */
export const getAvailableProperties = (items, properties) => {
  const used = new Set(items.map(getItemProperty));

  return properties.filter((property) => !used.has(property));
};

/**
 * Get a new list with the given property, which comes after the image itself.
 * @param {string} property Property.
 * @returns {PropertyItem[]} List.
 */
export const createPropertyList = (property) => [...new Set([REQUIRED_PROPERTY, property])];

/**
 * Turn an item into an object, to give the property options, or back into its name. An object whose
 * name has been cleared stays as it is, as there’s no telling which property it was for.
 * @param {PropertyItem} item Item.
 * @param {boolean} customized Whether the property has options.
 * @returns {PropertyItem} Item.
 */
export const customizeItem = (item, customized) =>
  customized ? { name: getItemProperty(item) } : getItemProperty(item) || item;
