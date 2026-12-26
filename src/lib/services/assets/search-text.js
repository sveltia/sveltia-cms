import { getAssetMetadata } from '$lib/services/assets/metadata';
import {
  getAssetMetadataFields,
  getCustomFieldSearchText,
} from '$lib/services/assets/metadata-fields';
import { getAssetReferenceTexts } from '$lib/services/assets/reference-text';
import { getAssetTagChoices, getAssetTagLabels } from '$lib/services/assets/tags';
import { getAssetMetadataOptions } from '$lib/services/integrations/media-libraries/default';
import { normalize } from '$lib/services/search/util';

/**
 * @import { Asset, AssetMetadata, RelationOption } from '$lib/types/private';
 * @import { NormalizedAssetMetadataField } from '$lib/services/assets/metadata-fields';
 * @import { AssetReferenceText } from '$lib/services/assets/reference-text';
 */

/**
 * @typedef {object} MetadataSearchText
 * @property {RelationOption[] | undefined} tagOptions Options the tags were labeled with, if any.
 * @property {NormalizedAssetMetadataField[] | undefined} fields Custom properties the text of the
 * custom values was taken with, if any.
 * @property {string[]} fragments Each piece of text.
 * @property {string} text All the pieces in one string.
 */

/**
 * What the searchable text of the assets is made with, taken once per search rather than for every
 * asset.
 * @typedef {object} AssetSearchContext
 * @property {RelationOption[] | undefined} tagOptions Options to label the tags with, if the tags
 * come from a collection.
 * @property {NormalizedAssetMetadataField[] | undefined} fields Custom properties, if any are
 * configured.
 * @property {Map<string, AssetReferenceText>} referenceTexts Text written next to each asset in
 * the entries, keyed by asset path.
 */

/**
 * Number of characters of a long text shown before the first matching word.
 */
const EXCERPT_LEAD = 8;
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
 * @returns {string[]} Each piece of text.
 */
const createMetadataFragments = (metadata, tagOptions, fields) => {
  const { credit = '', alt = {}, description = {}, license, tags = [] } = metadata;

  // An empty credit, the most common case, isn’t parsed
  const creditText = credit
    ? new DOMParser().parseFromString(credit, 'text/html').body.textContent
    : '';

  return /** @type {string[]} */ (
    [
      creditText,
      ...Object.values(alt),
      ...Object.values(description),
      license?.name,
      ...tags,
      ...(tagOptions ? getAssetTagLabels(tags, tagOptions) : []),
      ...(fields ? getCustomFieldSearchText(metadata.fields, fields) : []),
    ].filter(Boolean)
  );
};

/**
 * Get what the searchable text of the assets is made with. A search takes it once and passes it to
 * {@link getAssetSearchText} for every asset, so the media library options and the entries aren’t
 * read again for each of them. Each part is only read once an asset needs it.
 * @returns {AssetSearchContext} Context.
 */
export const getAssetSearchContext = () => {
  /** @type {{ tagOptions?: RelationOption[] | undefined }} */
  const tags = {};
  /** @type {{ fields?: NormalizedAssetMetadataField[] | undefined }} */
  const custom = {};
  /** @type {Map<string, AssetReferenceText> | undefined} */
  let referenceTexts;

  return {
    /**
     * Text written next to each asset in the entries.
     * @returns {Map<string, AssetReferenceText>} Text keyed by asset path.
     */
    get referenceTexts() {
      referenceTexts ??= getAssetReferenceTexts();

      return referenceTexts;
    },
    /**
     * Options to label the tags with, if the tags come from a collection.
     * @returns {RelationOption[] | undefined} Options.
     */
    get tagOptions() {
      if (!('tagOptions' in tags)) {
        tags.tagOptions = getAssetMetadataOptions().tags ? getAssetTagChoices().options : undefined;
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
 * Get the text of the metadata of the given asset, cached until the metadata or the configuration
 * of its tags and custom properties changes.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @param {AssetSearchContext} context Context.
 * @returns {MetadataSearchText | undefined} Text, or `undefined` if the asset has no metadata.
 */
const getMetadataText = (asset, context) => {
  const metadata = getAssetMetadata(asset);

  if (!metadata) {
    return undefined;
  }

  const tagOptions = metadata.tags ? context.tagOptions : undefined;
  const fields = metadata.fields ? context.fields : undefined;
  let cached = metadataTextCache.get(metadata);

  if (!cached || cached.tagOptions !== tagOptions || cached.fields !== fields) {
    const fragments = createMetadataFragments(metadata, tagOptions, fields);

    cached = { tagOptions, fields, fragments, text: fragments.join(' ') };
    metadataTextCache.set(metadata, cached);
  }

  return cached;
};

/**
 * Get the text of the given asset that a search can match: its name or path, the text of its
 * metadata, and the text written next to it in the entries, such as a caption.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @param {string} name Name or path the asset is listed with.
 * @param {AssetSearchContext} [context] Context from {@link getAssetSearchContext}, which a search
 * over many assets should take once. Taken for the asset otherwise.
 * @returns {string} Text.
 */
export const getAssetSearchText = (asset, name, context) => {
  const _context = context ?? getAssetSearchContext();

  return [
    name,
    getMetadataText(asset, _context)?.text,
    _context.referenceTexts.get(asset.path)?.text,
  ]
    .filter(Boolean)
    .join(' ');
};

/**
 * Get the part of a long text that shows the first of the given words, so it’s not cut off.
 * @param {string} text Text.
 * @param {string[]} tokens Words found in the text.
 * @returns {string} Text, starting shortly before the word if it’s far from the beginning.
 */
const getExcerpt = (text, tokens) => {
  const lowerCaseText = text.toLowerCase();
  // A word only found once normalized, e.g. without its accent, has no position here
  const positions = tokens.map((token) => lowerCaseText.indexOf(token)).filter((i) => i >= 0);
  const position = positions.length ? Math.min(...positions) : 0;

  if (position <= EXCERPT_LEAD * 2) {
    return text;
  }

  const space = text.lastIndexOf(' ', position - EXCERPT_LEAD);
  // Text without spaces near the word, e.g. in Japanese, is cut at a fixed length
  let start = space > position - EXCERPT_LEAD * 2 ? space + 1 : position - EXCERPT_LEAD;

  // Don’t split a surrogate pair
  if (/^[\uDC00-\uDFFF]/.test(text.slice(start))) {
    start -= 1;
  }

  return `…${text.slice(start)}`;
};

/**
 * Get the text that explains why the given asset is found, when its name alone doesn’t: the one of
 * the captions, other text next to it in the entries, or metadata values with most of the words
 * missing from the name.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @param {string} name Name or path the asset is listed with.
 * @param {string[]} tokens Search words from `tokenize()`.
 * @param {AssetSearchContext} context Context from {@link getAssetSearchContext}.
 * @returns {string | undefined} Text, or `undefined` if the name contains all the words or there’s
 * nothing to show.
 */
export const getAssetMatchText = (asset, name, tokens, context) => {
  const normalizedName = normalize(name);
  const missing = tokens.filter((token) => !normalizedName.includes(token));

  if (!missing.length) {
    return undefined;
  }

  let best = '';
  let bestCount = 0;

  [
    ...(context.referenceTexts.get(asset.path)?.fragments ?? []),
    ...(getMetadataText(asset, context)?.fragments ?? []),
  ].forEach((fragment) => {
    const normalizedFragment = normalize(fragment);
    const count = missing.filter((token) => normalizedFragment.includes(token)).length;

    if (count > bestCount) {
      best = fragment;
      bestCount = count;
    }
  });

  return best ? getExcerpt(best, missing) : undefined;
};
