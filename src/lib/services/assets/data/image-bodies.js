import equal from 'fast-deep-equal';

import { getNewValue } from '$lib/services/assets/data/image-values';
import { createMediaSourceResolver } from '$lib/services/assets/reference-source';
import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import { isCustomImageComponentId } from '$lib/services/contents/fields/rich-text/components/image';
import {
  getImageTagEnd,
  parseImageElement,
  toImageHTML,
} from '$lib/services/contents/fields/rich-text/components/image-attributes';
import { GLOBAL_IMAGE_TAG_REGEX } from '$lib/services/contents/fields/rich-text/constants';
import { getEditorComponentDefs } from '$lib/services/contents/fields/rich-text/options';
import {
  getCodeRanges,
  isWithinRanges,
} from '$lib/services/contents/fields/rich-text/previews/syntax';

/**
 * @import {
 * AssetReference,
 * Entry,
 * ResolvedEditorComponentDefinition,
 * } from '$lib/types/private';
 * @import { Field, RichTextField } from '$lib/types/public';
 * @import { NewImageInfo } from '$lib/services/assets/data/image-values';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Get the built-in image component of a RichText or Markdown field with the `image_fields` option.
 * @param {Field} fieldConfig Field configuration.
 * @returns {ResolvedEditorComponentDefinition | undefined} Component, if any.
 */
export const getCustomImageComponent = (fieldConfig) =>
  RICH_TEXT_FIELD_TYPES.includes(/** @type {string} */ (fieldConfig.widget))
    ? getEditorComponentDefs(/** @type {RichTextField} */ (fieldConfig)).find(({ id }) =>
        isCustomImageComponentId(id),
      )
    : undefined;

/**
 * Update the properties of the images in a Markdown or RichText body for the new files. Only an
 * image written in HTML has any of these properties. The rest of the body is left as it is.
 * @param {object} args Arguments.
 * @param {AssetReference} args.reference Field holding the body.
 * @param {Entry} args.entry Copy of the entry, to be modified.
 * @param {(path: string, index: number) => NewImageInfo | undefined} args.getInfo Function to get
 * what’s known about the new file of the asset at the given path, if it’s being replaced. The index
 * is the position among all the `<img>` elements in the body.
 * @param {ImageEdit} [args.edit] What has been done to the image, if it’s been edited.
 * @param {boolean} args.clearMetadata Whether the metadata of the asset is being deleted.
 * @returns {boolean} Whether anything has changed.
 */
export const updateBody = ({ reference, entry, getInfo, edit, clearMetadata }) => {
  const { collection, collectionFile, isIndexFile, locale, keyPath, fieldConfig } = reference;
  const { content } = entry.locales[locale];
  const value = /** @type {string} */ (content[keyPath]);
  const { fields } = /** @type {{ fields: Field[] }} */ (getCustomImageComponent(fieldConfig));
  const properties = fields.map(({ name }) => name);

  const resolve = createMediaSourceResolver({
    entry,
    collectionName: collection.name,
    fileName: collectionFile?.name,
    locale,
    keyPath,
    valueMap: content,
    isIndexFile,
    fieldConfig,
  });

  const codeRanges =
    getValueFormat(/** @type {RichTextField} */ (fieldConfig)) === 'html'
      ? []
      : getCodeRanges(value);

  let count = 0;

  const newValue = value.replace(GLOBAL_IMAGE_TAG_REGEX, (tag, offset) => {
    const index = count;

    count += 1;

    const img = isWithinRanges(offset, codeRanges)
      ? undefined
      : new DOMParser().parseFromString(tag, 'text/html').querySelector('img');

    const { props, complete } = img ? parseImageElement(img, properties) : {};

    // An image with any other attribute is left as it is, as in the editor
    if (!props || !complete) {
      return tag;
    }

    const { asset } = resolve(props.src) ?? {};
    const info = asset ? getInfo(asset.path, index) : undefined;

    if (!info) {
      return tag;
    }

    let changed = false;

    fields.forEach((subField) => {
      const { name } = subField;
      const current = props[name];

      if (current === null || current === '' || current === undefined) {
        return;
      }

      const updated = getNewValue({ subField, value: current, locale, info, edit, clearMetadata });

      if (updated !== undefined && !equal(updated, current)) {
        props[name] = updated;
        changed = true;
      }
    });

    return changed ? toImageHTML({ ...props, html: getImageTagEnd(tag) }) : tag;
  });

  if (newValue === value) {
    return false;
  }

  content[keyPath] = newValue;

  return true;
};
