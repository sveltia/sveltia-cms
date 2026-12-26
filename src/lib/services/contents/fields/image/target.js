import { getMediaFieldSource } from '$lib/services/assets/media-field';
import { getDraftAssetMetadata } from '$lib/services/contents/draft/asset-metadata';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import { getContentByPrefix, getParentKeyPath } from '$lib/services/contents/entry/key-paths';
import { getImageKeyPathPrefix } from '$lib/services/contents/fields/image/properties';
import { stripComponentNamePrefix } from '$lib/services/contents/fields/rich-text';
import { getComponentDef } from '$lib/services/contents/fields/rich-text/components/definitions';

/**
 * @import {
 * Asset,
 * AssetMetadata,
 * DraftValueStoreKey,
 * EntryDraft,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * FieldWithSubFields,
 * ImageField,
 * VideoField,
 * } from '$lib/types/public';
 * @import { YouTubeVideo } from '$lib/services/utils/media/video/youtube';
 */

/**
 * Where the source of an image or a video is held: the subfield of an expanded Image or Video
 * field.
 * @typedef {object} ImageTarget
 * @property {EntryDraft} draft Entry draft.
 * @property {InternalLocaleCode} locale Locale being edited.
 * @property {DraftValueStoreKey} valueStoreKey Value store key of the source.
 * @property {FieldKeyPath} keyPath Key path of the source, e.g. `cover.src`.
 * @property {string} [typedKeyPath] Typed key path of the source, for a field-level media folder.
 * @property {string} [componentName] Name of the rich text editor component the field belongs to,
 * if any.
 * @property {ImageField | VideoField} [fieldConfig] Configuration of the source’s subfield.
 */

/**
 * File the source of an image points to.
 * @typedef {object} ImageFile
 * @property {string} [url] URL the image can be loaded from: that of an image on an external
 * location, or the blob URL of a file not saved yet.
 * @property {File} [file] File not saved yet.
 * @property {Asset} [asset] Asset in the repository.
 * @property {AssetMetadata} [metadata] Metadata of the asset or the file, if any.
 * @property {YouTubeVideo} [youtube] YouTube video in a Video field.
 */

/**
 * Find the file the source of an image points to.
 * @param {ImageTarget} target Target.
 * @param {unknown} value Source: an asset path, a URL, or the blob URL of a file not saved yet.
 * @returns {ImageFile} File. Empty if there’s none.
 */
export const getImageFile = (
  { draft, locale, typedKeyPath, componentName, fieldConfig },
  value,
) => {
  if (typeof value !== 'string' || !value) {
    return {};
  }

  const { collectionName, fileName, originalEntry: entry, files } = draft;

  if (files[value]) {
    return { url: value, file: files[value].file, metadata: files[value].metadata };
  }

  const { asset, url, youtube } =
    getMediaFieldSource({
      value,
      entry,
      collectionName,
      fileName,
      componentName,
      typedKeyPath,
      fieldConfig,
      locale,
    }) ?? {};

  return asset
    ? { asset, metadata: getDraftAssetMetadata(draft, { value, asset }) }
    : { url, youtube };
};

/**
 * Get the key path of the image whose source is held at the given key path.
 * @param {ImageTarget} target Target.
 * @returns {FieldKeyPath} Key path, e.g. `cover` for `cover.src`.
 */
export const getImageKeyPath = ({ keyPath }) => getParentKeyPath(keyPath);

/**
 * Get the field holding the image whose source is held at the given key path.
 * @param {ImageTarget} target Target.
 * @returns {FieldWithSubFields} Object field, or the List field the image is an item of.
 */
export const getImageField = (target) => {
  const { draft, locale, valueStoreKey, componentName } = target;
  const imageKeyPath = getImageKeyPath(target);
  const keyPath = stripComponentNamePrefix(imageKeyPath);
  const prefix = imageKeyPath.slice(0, imageKeyPath.length - keyPath.length);
  const valueMap = draft[valueStoreKey][locale];

  return /** @type {FieldWithSubFields} */ (
    getField(
      getDraftFieldArgs(draft, {
        keyPath,
        // A variable type along the key path is looked up without the component’s prefix as well
        valueMap: prefix ? getContentByPrefix(valueMap, prefix, { live: true }) : valueMap,
        componentName,
      }),
    )
  );
};

/**
 * Check whether the given target is the source of the built-in image component of the rich text
 * editor, whose own fields hold the properties, rather than a subfield.
 * @param {ImageTarget} target Target.
 * @returns {boolean} Result.
 */
export const isImageComponentSource = ({ keyPath }) => getImageKeyPathPrefix(keyPath).endsWith(':');

/**
 * Get the subfields of the image whose source is held at the given key path.
 * @param {ImageTarget} target Target.
 * @returns {Field[]} Subfields.
 */
export const getImageSubFields = (target) =>
  isImageComponentSource(target)
    ? /** @type {{ fields: Field[] }} */ (
        getComponentDef(/** @type {string} */ (target.componentName))
      ).fields
    : getImageField(target).fields;
