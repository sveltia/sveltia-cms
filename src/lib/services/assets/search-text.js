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
 * Configuration the metadata text of the assets is made with, taken once per search rather than
 * for every asset.
 * @typedef {object} AssetSearchContext
 * @property {RelationOption[] | undefined} tagOptions Options to label the tags with, if the tags
 * come from a collection.
 * @property {NormalizedAssetMetadataField[] | undefined} fields Custom properties, if any are
 * configured.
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

  // An empty credit, the most common case, isn’t parsed
  const creditText = credit
    ? new DOMParser().parseFromString(credit, 'text/html').body.textContent
    : '';

  return [
    creditText,
    ...Object.values(alt),
    ...Object.values(description),
    license?.name,
    ...tags,
    ...(tagOptions ? getAssetTagLabels(tags, tagOptions) : []),
    ...(fields ? getCustomFieldSearchText(metadata.fields, fields) : []),
  ]
    .filter(Boolean)
    .join(' ');
};

/**
 * Get the configuration the metadata text of the assets is made with. A search takes it once and
 * passes it to {@link getAssetSearchText} for every asset, so the media library options aren’t
 * read again for each of them. Each part is only read once an asset needs it, so a search over
 * assets without metadata reads nothing.
 * @returns {AssetSearchContext} Context.
 */
export const getAssetSearchContext = () => {
  /** @type {{ tagOptions?: RelationOption[] | undefined }} */
  const tags = {};
  /** @type {{ fields?: NormalizedAssetMetadataField[] | undefined }} */
  const custom = {};

  return {
    /**
     * Options to label the tags with, if the tags come from a collection.
     * @returns {RelationOption[] | undefined} Options.
     */
    get tagOptions() {
      if (!('tagOptions' in tags)) {
        tags.tagOptions = getDefaultMediaLibraryOptions().config.tags
          ? getAssetTagChoices().options
          : undefined;
      }

      return tags.tagOptions;
    },
    /**
     * Custom properties, if any are configured.
     * @returns {NormalizedAssetMetadataField[] | undefined} Fields.
     */
    get fields() {
      if (!('fields' in custom)) {
        // A list of custom properties is only taken while any are configured, as the empty list
        // isn’t the same one every time, which would never hit the cache
        const configuredFields = getAssetMetadataFields();

        custom.fields = configuredFields.length ? configuredFields : undefined;
      }

      return custom.fields;
    },
  };
};

/**
 * Get the text of the given asset that a search can match: its name or path and the text of its
 * metadata. The text of the metadata is cached until the metadata or the configuration of its tags
 * and custom properties changes.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @param {string} name Name or path the asset is listed with.
 * @param {AssetSearchContext} [context] Configuration from {@link getAssetSearchContext}, which a
 * search over many assets should take once. Taken for the asset otherwise.
 * @returns {string} Text.
 */
export const getAssetSearchText = (asset, name, context) => {
  const metadata = getAssetMetadata(asset);

  if (!metadata) {
    return name;
  }

  const _context = context ?? getAssetSearchContext();
  const tagOptions = metadata.tags ? _context.tagOptions : undefined;
  const fields = metadata.fields ? _context.fields : undefined;
  let cached = metadataTextCache.get(metadata);

  if (!cached || cached.tagOptions !== tagOptions || cached.fields !== fields) {
    cached = { tagOptions, fields, text: createMetadataText(metadata, tagOptions, fields) };
    metadataTextCache.set(metadata, cached);
  }

  return [name, cached.text].filter(Boolean).join(' ');
};
