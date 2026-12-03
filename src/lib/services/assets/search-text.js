import { getAssetMetadata } from '$lib/services/assets/metadata';
import {
  getAssetMetadataFields,
  getCustomFieldSearchText,
} from '$lib/services/assets/metadata-fields';
import { getAssetTagChoices, getAssetTagLabels } from '$lib/services/assets/tags';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';

/**
 * @import { Asset, AssetMetadata, RelationOption } from '$lib/types/private';
 * @import { NormalizedAssetMetadataField } from '$lib/services/assets/metadata-fields';
 */

/**
 * @typedef {object} MetadataSearchText
 * @property {RelationOption[] | undefined} tagOptions Options the tags were labeled with, if any.
 * @property {NormalizedAssetMetadataField[] | undefined} fields Custom properties the text of the
 * custom values was taken with, if any.
 * @property {string} text Text.
 */

/**
 * Searchable text of the metadata of the assets, keyed by the metadata object, along with the
 * configuration it was made with, so the credit isn’t parsed again on every keystroke of a search.
 * @type {WeakMap<AssetMetadata, MetadataSearchText>}
 */
const metadataTextCache = new WeakMap();

/**
 * Get the text of the given metadata that a search can match: the credit, such as the
 * photographer’s name, the alternative text and description in every locale, the license name, the
 * tags along with their labels, and the text of the custom properties.
 * @param {AssetMetadata} metadata Metadata.
 * @param {RelationOption[] | undefined} tagOptions Options to label the tags with, if the tags come
 * from a collection.
 * @param {NormalizedAssetMetadataField[] | undefined} fields Custom properties, if the asset has
 * values for any.
 * @returns {string} Text.
 */
const createMetadataText = (metadata, tagOptions, fields) => {
  const { credit = '', alt = {}, description = {}, license, tags = [] } = metadata;
  const creditText = new DOMParser().parseFromString(credit, 'text/html').body.textContent;

  return [
    creditText,
    ...Object.values(alt),
    ...Object.values(description),
    license?.name,
    ...tags,
    ...(tagOptions ? getAssetTagLabels(tags, tagOptions) : []),
    ...(fields ? getCustomFieldSearchText(metadata.fields) : []),
  ]
    .filter(Boolean)
    .join(' ');
};

/**
 * Get the text of the given asset that a search can match: its name or path and the text of its
 * metadata. The text of the metadata is cached until the metadata or the configuration of its tags
 * and custom properties changes.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @param {string} name Name or path the asset is listed with.
 * @returns {string} Text.
 */
export const getAssetSearchText = (asset, name) => {
  const metadata = getAssetMetadata(asset);

  if (!metadata) {
    return name;
  }

  const tagOptions =
    metadata.tags && getDefaultMediaLibraryOptions().config.tags
      ? getAssetTagChoices().options
      : undefined;

  // A list of custom properties is only taken while any are configured, as the empty list isn’t
  // the same one every time, which would never hit the cache
  const configuredFields = metadata.fields ? getAssetMetadataFields() : [];
  const fields = configuredFields.length ? configuredFields : undefined;
  let cached = metadataTextCache.get(metadata);

  if (!cached || cached.tagOptions !== tagOptions || cached.fields !== fields) {
    cached = { tagOptions, fields, text: createMetadataText(metadata, tagOptions, fields) };
    metadataTextCache.set(metadata, cached);
  }

  return [name, cached.text].filter(Boolean).join(' ');
};
