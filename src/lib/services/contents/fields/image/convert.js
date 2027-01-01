import { isObject } from '@sveltia/utils/object';

import {
  getImageSrcField,
  isExpandedImageField,
} from '$lib/services/contents/fields/image/properties';
import { createContentConverter } from '$lib/services/contents/fields/list/converter';
import { isPlainObject } from '$lib/services/utils/object';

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
    getImageSrcField(/** @type {FieldWithSubFields} */ (field).fields)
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

/**
 * Check whether the given item of a list of images has nothing in it: an empty string, `null`, or
 * an object with none of the image’s properties filled in. One with any other property isn’t empty,
 * whatever its value, as the name can be text in itself.
 * @param {any} item Item.
 * @param {Field[]} fields Subfields of the Image field.
 * @returns {boolean} Result.
 */
const isEmptyImage = (item, fields) =>
  (item ?? '') === '' ||
  (isPlainObject(item) &&
    Object.entries(item).every(
      ([key, value]) => (value ?? '') === '' && fields.some(({ name }) => name === key),
    ));

/**
 * Check whether {@link convertImageValues} loses a value of the given content: any image but the
 * first of a list, if the field takes only one. A file can be left with such a list if the field
 * took several images before, until the entry is saved again.
 * @param {Record<string, any>} content Unflattened entry content.
 * @param {Field[]} fields Fields the content is made of.
 * @returns {boolean} Result.
 */
export const losesImages = (content, fields) => {
  let lost = false;

  const search = createContentConverter({
    matches: isExpandedImageField,
    // eslint-disable-next-line jsdoc/require-jsdoc
    before: (value, field) => {
      const { fields: subfields } = /** @type {FieldWithSubFields} */ (field);

      lost ||=
        field.widget === 'object' &&
        Array.isArray(value) &&
        value.slice(1).some((item) => !isEmptyImage(item, subfields));

      return convertImageValue(value, field);
    },
  });

  search(content, fields);

  return lost;
};
