import { isObject } from '@sveltia/utils/object';

import { isFieldsetInclude } from '$lib/services/config/fieldset-include';
import { getItemPropertyName } from '$lib/services/config/image-fields';
import { DEFAULT_SEO_PROPERTIES, isOrdinaryField } from '$lib/services/config/seo-fields';

/**
 * Item of the option listing the properties of an image, a video, a page or a date: the `fields`
 * option of an Image, Video, SEO or DateTime field, or the `image_fields` option of a RichText or
 * Markdown field. It’s the name of a property, or an object to give it options. An SEO field can
 * also have ordinary fields, and includes of fieldsets.
 * @typedef {string | Record<string, any>} PropertyItem
 */

/**
 * Property an image or a video can’t do without, which every list has to have.
 */
const REQUIRED_PROPERTY = 'src';
/**
 * Property a date can’t do without, which every list of a DateTime field has to have.
 */
const REQUIRED_DATE_PROPERTY = 'datetime';
/**
 * Options that only the time zone of a DateTime field uses.
 */
const TIME_ZONE_OPTIONS = ['options'];

/**
 * Options that only some of the properties of an SEO field use.
 * @type {Record<string, string[]>}
 */
const SEO_OPTION_PROPERTIES = {
  length: ['title', 'description'],
  fallback: ['title', 'description'],
  fields: ['image'],
  media_folder: ['image'],
  public_folder: ['image'],
};

/**
 * Check whether a list of properties is that of an image or a video, as opposed to a page.
 * @param {string[]} properties All the properties that can be listed.
 * @returns {boolean} Result.
 */
const isImageList = (properties) => properties.includes(REQUIRED_PROPERTY);
/**
 * Check whether a list of properties is that of a DateTime field.
 * @param {string[]} properties All the properties that can be listed.
 * @returns {boolean} Result.
 */
const isDateList = (properties) => properties.includes(REQUIRED_DATE_PROPERTY);

/**
 * Get the properties a new list starts with.
 * @param {string[]} properties All the properties that can be listed.
 * @returns {string[]} Properties.
 */
const getInitialProperties = (properties) => {
  if (isImageList(properties)) {
    return [REQUIRED_PROPERTY];
  }

  return isDateList(properties) ? [REQUIRED_DATE_PROPERTY] : DEFAULT_SEO_PROPERTIES;
};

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
 * Check whether an item is a field or a fieldset rather than a property, so it’s edited in the
 * field tree.
 * @param {PropertyItem} item Item.
 * @returns {boolean} Result.
 */
export const isFieldItem = (item) => isOrdinaryField(item) || isFieldsetInclude(item);

/**
 * Get the name an item is listed under, which is what it’s saved under.
 * @param {PropertyItem} item Item.
 * @returns {string} Name, or that of the property while the object has none, or the name of the
 * fieldset for an include.
 */
export const getItemName = (item) => {
  if (typeof item === 'string') {
    return item;
  }

  return isFieldsetInclude(item) ? item.include : item.name || getItemProperty(item);
};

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
 * Get a new list with the given property. The image itself always comes first in the list of an
 * image, and the date in that of a DateTime field, and a page keeps the properties it has by
 * default.
 * @param {string} property Property.
 * @param {string[]} properties All the properties that can be listed.
 * @returns {PropertyItem[]} List.
 */
export const createPropertyList = (property, properties) => [
  ...new Set([...getInitialProperties(properties), property]),
];

/**
 * Get the options that have no effect on a property, so they’re left out of its form.
 * @param {PropertyItem} item Item.
 * @param {string[]} properties All the properties that can be listed.
 * @returns {string[]} Option names.
 */
export const getUnusedOptions = (item, properties) => {
  if (isImageList(properties)) {
    return [];
  }

  if (isDateList(properties)) {
    return getItemProperty(item) === 'timezone' ? [] : TIME_ZONE_OPTIONS;
  }

  return Object.keys(SEO_OPTION_PROPERTIES).filter(
    (option) => !SEO_OPTION_PROPERTIES[option].includes(getItemProperty(item)),
  );
};

/**
 * Turn an item into an object, to give the property options, or back into its name. An object whose
 * name has been cleared stays as it is, as there’s no telling which property it was for.
 * @param {PropertyItem} item Item.
 * @param {boolean} customized Whether the property has options.
 * @returns {PropertyItem} Item.
 */
export const customizeItem = (item, customized) =>
  customized ? { name: getItemProperty(item) } : getItemProperty(item) || item;
