import { getCanonicalSlugKey } from '$lib/services/config/parser/utils/fields';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { getLocalizingKeyPaths, getSlugOptions } from '$lib/services/contents/collection/slug';
import { DEFAULT_ALIASES_KEY } from '$lib/services/contents/entry/aliases';
import { DEFAULT_PERMALINK_KEY } from '$lib/services/contents/entry/permalink';
import { DEFAULT_SLUG_KEY } from '$lib/services/contents/entry/slug-key';
import { determineStructure } from '$lib/services/contents/i18n/config';
import { I18N_STRUCTURES } from '$lib/services/contents/i18n/config/constants';
import { mergeI18nConfigs } from '$lib/services/contents/i18n/config/merge';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 * @import { CmsConfig, EntryCollection } from '$lib/types/public';
 */

/**
 * I18n structures that store each locale of an entry in a file of its own.
 * @type {string[]}
 */
const MULTI_FILE_STRUCTURES = [
  I18N_STRUCTURES.MULTIPLE_FILES,
  I18N_STRUCTURES.MULTIPLE_FOLDERS,
  I18N_STRUCTURES.MULTIPLE_ROOT_FOLDERS,
];

/**
 * Get the property name given with the `slug_field` option of an entry collection.
 * @param {EntryCollection} collection Entry collection config.
 * @returns {string | undefined} Property name, or `undefined` if the option is not set.
 */
const getConfiguredKey = ({ slug_field: option }) =>
  option === true ? DEFAULT_SLUG_KEY : option || undefined;

/**
 * Get why the `slug_field` option of an entry collection has no effect. This mirrors
 * `getSlugKey()`, which works on the normalized collection.
 * @param {object} args Arguments.
 * @param {CmsConfig | undefined} args.cmsConfig Site configuration.
 * @param {EntryCollection} args.collection Entry collection config.
 * @returns {'slug_field_nested' | 'slug_field_field' | 'slug_field_not_localized' | undefined}
 * Message key, or `undefined` if the option is in effect.
 */
const getIneffectiveReason = ({ cmsConfig, collection }) => {
  const { fields, folder, file, nested } = collection;

  if (nested) {
    return 'slug_field_nested';
  }

  if (fields?.some(({ name }) => name === getConfiguredKey(collection))) {
    return 'slug_field_field';
  }

  const i18nConfig = mergeI18nConfigs({ cmsConfig, collection });

  const structure = determineStructure(
    i18nConfig?.structure ?? I18N_STRUCTURES.SINGLE_FILE,
    undefined,
    folder,
    file,
  );

  const localized =
    !!i18nConfig?.locales?.length &&
    MULTI_FILE_STRUCTURES.includes(structure) &&
    // A template of the wrong type is reported against the JSON schema
    (getSlugOptions(collection).localized ||
      !!getLocalizingKeyPaths(/** @type {any} */ (collection)).length);

  return localized ? undefined : 'slug_field_not_localized';
};

/**
 * Check whether the `slug_field` option of an entry collection is in effect.
 * @param {object} args Arguments.
 * @param {CmsConfig | undefined} args.cmsConfig Site configuration.
 * @param {EntryCollection} args.collection Entry collection config.
 * @returns {boolean} Result.
 */
export const isSlugFieldActive = ({ cmsConfig, collection }) =>
  !!getConfiguredKey(collection) && !getIneffectiveReason({ cmsConfig, collection });

/**
 * Check the `slug_field` option of an entry collection: a property it can’t share with another
 * option, and a configuration it has no effect in.
 * @param {object} args Arguments.
 * @param {EntryCollection} args.collection Collection config to check.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const checkSlugField = ({ collection, context, collectors }) => {
  const key = getConfiguredKey(collection);

  if (!key) {
    return;
  }

  const { cmsConfig } = context;
  const { aliases_field: aliases = DEFAULT_ALIASES_KEY, permalink_field: permalink } = collection;

  const usedKeys = {
    canonical_slug: getCanonicalSlugKey({ cmsConfig, collection }),
    aliases_field: aliases === true ? DEFAULT_ALIASES_KEY : aliases,
    permalink_field: permalink === true ? DEFAULT_PERMALINK_KEY : permalink,
  };

  const option = Object.entries(usedKeys).find(([, value]) => value === key)?.[0];

  if (option) {
    addMessage({ strKey: 'slug_field_conflict', values: { key, option }, context, collectors });

    return;
  }

  const reason = getIneffectiveReason({ cmsConfig, collection });

  if (reason) {
    addMessage({ type: 'warning', strKey: reason, values: { key }, context, collectors });
  }
};
