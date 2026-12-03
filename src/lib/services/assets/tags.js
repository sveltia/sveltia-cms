import { getUsedAssetTags } from '$lib/services/assets/metadata';
import { getCollection } from '$lib/services/contents/collection';
import { getOptions, getRefEntries } from '$lib/services/contents/fields/relation/helpers';
import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { RelationOption } from '$lib/types/private';
 * @import { AssetTagOptions, RelationField } from '$lib/types/public';
 */

/**
 * @typedef {object} AssetTagChoices
 * @property {RelationOption[]} options Tags to choose from.
 * @property {boolean} restricted Whether only those tags can be given, as they come from the
 * collection the `tags` media library option names. Otherwise any tag can be entered, and the
 * options are the tags already given to the assets.
 */

/**
 * Relation field configurations made from the `tags` media library option, keyed by the option,
 * so the options built from the same configuration are cached.
 * @type {WeakMap<AssetTagOptions, RelationField>}
 */
const relationFieldCache = new WeakMap();

/**
 * Get the Relation field configuration that lists the tags the given option names.
 * @param {AssetTagOptions} tagOptions The `tags` media library option.
 * @returns {RelationField} Field configuration.
 */
const getTagRelationField = (tagOptions) =>
  getOrCreate(relationFieldCache, tagOptions, () => ({
    name: 'tags',
    widget: 'relation',
    multiple: true,
    ...tagOptions,
  }));

/**
 * Options with their values turned into strings, keyed by the original options, which the relation
 * option cache keeps while the referenced entries stay the same.
 * @type {WeakMap<RelationOption[], RelationOption[]>}
 */
const stringOptionCache = new WeakMap();

/**
 * Get the given options with their values turned into strings, as a tag is stored as a string,
 * while an entry field taken as the value can hold a number, e.g. an ID.
 * @param {RelationOption[]} options Options.
 * @returns {RelationOption[]} Options.
 */
const getStringOptions = (options) =>
  getOrCreate(stringOptionCache, options, () =>
    options.map((option) => ({ ...option, value: String(option.value) })),
  );

/**
 * Get the tags an asset can be given in its metadata: the entries of the collection the `tags`
 * media library option names, or the tags already given to the assets.
 * @returns {AssetTagChoices} Tags.
 */
export const getAssetTagChoices = () => {
  const { tags: tagOptions } = getDefaultMediaLibraryOptions().config;

  if (!tagOptions) {
    return {
      options: getUsedAssetTags().map((tag) => ({ label: tag, value: tag, searchValue: tag })),
      restricted: false,
    };
  }

  const fieldConfig = getTagRelationField(tagOptions);
  const locale = getCollection(tagOptions.collection)?._i18n.defaultLocale ?? DEFAULT_LOCALE_KEY;

  return {
    options: getStringOptions(
      getOptions({ locale, fieldConfig, refEntries: getRefEntries(fieldConfig) }),
    ),
    restricted: true,
  };
};

/**
 * Get the options of the tag selector of the Edit Metadata dialog: the tags to choose from, along
 * with the given tags that aren’t among them, e.g. one added in the dialog or one no longer in the
 * collection, so they can be shown and removed.
 * @param {RelationOption[]} options Tags to choose from.
 * @param {string[]} tags Tags the asset is given.
 * @returns {RelationOption[]} Options.
 */
export const getAssetTagSelectorOptions = (options, tags) => [
  ...options,
  ...tags
    .filter((tag) => !options.some(({ value }) => value === tag))
    .map((tag) => ({ label: tag, value: tag, searchValue: tag })),
];

/**
 * Labels of the tags keyed by tag, for each list of options, which the relation option cache keeps
 * while the referenced entries stay the same, so a search doesn’t build the map for every asset.
 * @type {WeakMap<RelationOption[], Map<string, string>>}
 */
const labelMapCache = new WeakMap();

/**
 * Get the labels of the given tags, as the collection the `tags` media library option names gives
 * them. A tag that isn’t among its entries is labeled with itself.
 * @param {string[]} tags Tags.
 * @param {RelationOption[]} [options] Options from {@link getAssetTagChoices}, if already at hand.
 * @returns {string[]} Labels.
 */
export const getAssetTagLabels = (tags, options = getAssetTagChoices().options) => {
  const labelMap = getOrCreate(
    labelMapCache,
    options,
    () => new Map(options.map(({ value, label }) => [value, label])),
  );

  return tags.map((tag) => labelMap.get(tag) ?? tag);
};
