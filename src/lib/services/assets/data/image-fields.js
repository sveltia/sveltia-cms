import { getNewValue } from '$lib/services/assets/data/image-values';
import { getField } from '$lib/services/contents/entry/fields';
import { getParentKeyPath } from '$lib/services/contents/entry/key-paths';
import { getImageProperty } from '$lib/services/contents/fields/image/properties';

/**
 * @import { AssetReference, Entry } from '$lib/types/private';
 * @import { Field, FieldWithSubFields } from '$lib/types/public';
 * @import { NewImageInfo } from '$lib/services/assets/data/image-values';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Check whether the given field holds the source of an image saved along with its other properties,
 * with the `fields` option of the Image field.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const isImageFieldSource = (fieldConfig) => getImageProperty(fieldConfig) === 'src';

/**
 * Update the properties saved along with an image in an entry, with the `fields` option of the
 * Image field, for a new file.
 * @param {object} args Arguments.
 * @param {AssetReference} args.reference Field holding the source of the image.
 * @param {Entry} args.entry Copy of the entry, to be modified.
 * @param {NewImageInfo} args.info What’s known about the new file.
 * @param {ImageEdit} [args.edit] What has been done to the image, if it’s been edited.
 * @param {boolean} args.clearMetadata Whether the metadata of the asset is being deleted.
 * @returns {boolean} Whether anything has changed.
 */
export const updateImageField = ({ reference, entry, ...args }) => {
  const { collection, collectionFile, isIndexFile, locale, keyPath: srcKeyPath } = reference;
  const { content } = entry.locales[locale];
  const imageKeyPath = getParentKeyPath(srcKeyPath);

  const { fields } = /** @type {FieldWithSubFields} */ (
    getField({
      collectionName: collection.name,
      fileName: collectionFile?.name,
      valueMap: content,
      keyPath: imageKeyPath,
      isIndexFile,
    })
  );

  let changed = false;

  fields.forEach((subField) => {
    const keyPath = `${imageKeyPath}.${subField.name}`;
    const isFocus = getImageProperty(subField) === 'focus';

    const value = isFocus
      ? { x: content[`${keyPath}.x`], y: content[`${keyPath}.y`] }
      : content[keyPath];

    // A property that hasn’t been saved isn’t added
    if (value === undefined) {
      return;
    }

    const newValue = getNewValue({ ...args, subField, value, locale });

    if (
      newValue === undefined ||
      newValue === value ||
      (isFocus && newValue?.x === value.x && newValue?.y === value.y)
    ) {
      return;
    }

    if (isFocus && newValue) {
      content[`${keyPath}.x`] = newValue.x;
      content[`${keyPath}.y`] = newValue.y;
    } else {
      if (isFocus) {
        delete content[`${keyPath}.x`];
        delete content[`${keyPath}.y`];
      }

      content[keyPath] = newValue;
    }

    changed = true;
  });

  return changed;
};
