import { isObject } from '@sveltia/utils/object';

import {
  getImageProperty,
  isExpandedImageField,
} from '$lib/services/contents/fields/image/properties';
import { createContentConverter } from '$lib/services/contents/fields/list/converter';

/**
 * @import { ImagePropertyField } from '$lib/types/private';
 * @import { Field, FieldWithSubFields } from '$lib/types/public';
 */

/**
 * Convert the images in the given value of an Image field with the `fields` option.
 * @param {any} value Stored value.
 * @param {Field} field Field configuration.
 * @returns {any} Converted value. It’s the same value if nothing has changed. `undefined` for an
 * empty string, which stands for no image, so the field gets its default value.
 */
const convertImageValue = (value, field) => {
  const { name: srcName } = /** @type {ImagePropertyField} */ (
    /** @type {FieldWithSubFields} */ (field).fields.find((f) => getImageProperty(f) === 'src')
  );

  /**
   * Convert an image saved as a string to an object holding its source.
   * @param {any} item Image.
   * @returns {any} Object, or the item as is if it’s not a string.
   */
  const toObject = (item) =>
    typeof item === 'string' ? (item ? { [srcName]: item } : undefined) : item;

  if (field.widget === 'object') {
    // The first of several images is kept if the field no longer takes more than one
    return toObject(Array.isArray(value) ? value[0] : value);
  }

  // The only image is kept if the field now takes more than one
  const items =
    typeof value === 'string' || (isObject(value) && srcName in value) ? [value] : value;

  return Array.isArray(items) && (items !== value || items.some((i) => typeof i === 'string'))
    ? items.map(toObject).filter((item) => item !== undefined)
    : value;
};

/**
 * Convert the images saved as a string, before the `fields` option was added to the Image field, to
 * the object the field holds with the option, at any depth in unflattened entry content, or in the
 * values of a rich text editor component. This is done as soon as an entry is read. An image in an
 * entry that hasn’t been saved since then is still found that way by everything looking for it,
 * e.g. to tell whether an asset is used.
 * @see https://github.com/sveltia/sveltia-cms/issues/936
 */
export const convertImageValues = createContentConverter({
  matches: isExpandedImageField,
  before: convertImageValue,
});
