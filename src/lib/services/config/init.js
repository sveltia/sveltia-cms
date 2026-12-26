import deepmerge from '@fastify/deepmerge';
import { _ } from '@sveltia/i18n';
import { getHash } from '@sveltia/utils/crypto';
import { isObject } from '@sveltia/utils/object';
import { isURL } from '@sveltia/utils/string';

import { offline } from '$lib/services/app/connectivity';
import { allAssetFolders } from '$lib/services/assets/folders';
import { loadTransliterator } from '$lib/services/common/slug/transliterate';
import {
  cmsConfig,
  cmsConfigErrors,
  cmsConfigUnreachable,
  cmsConfigVersion,
  collectors,
  rawCmsConfig,
} from '$lib/services/config';
import { checkConfig } from '$lib/services/config/check';
import { DEV_SITE_URL } from '$lib/services/config/constants';
import { getAllAssetFolders } from '$lib/services/config/folders/assets';
import { getAllEntryFolders } from '$lib/services/config/folders/entries';
import { fetchCmsConfig } from '$lib/services/config/loader';
import { checkRootDirPaths } from '$lib/services/config/parser/root-dir';
import { dropFailedPendingConfig, getPendingConfig } from '$lib/services/config/pending';
import { validateSchemaIfChanged } from '$lib/services/config/schema-check';
import { getSingleConfigFileSource, resetConfigSource } from '$lib/services/config/source';
import { allEntryFolders } from '$lib/services/contents';
import { collectionCacheMap } from '$lib/services/contents/collection';
import { fieldConfigCacheMap } from '$lib/services/contents/entry/fields';
import { loadDayjsLocales } from '$lib/services/contents/fields/date-time/locales';
import { optionCacheMap } from '$lib/services/contents/fields/relation/helpers';
import { prefs } from '$lib/services/user/prefs.svelte';
import { stripLeadingDotSlash } from '$lib/services/utils/file';
import { isNetworkError } from '$lib/services/utils/networking';

/**
 * @import { InternalCmsConfig } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

const { DEV } = import.meta.env;
/**
 * Deep merge two config objects, concatenating arrays.
 */
const merge = deepmerge();

/**
 * Update the entry and asset folder lists based on the given configuration.
 * @param {InternalCmsConfig} config Parsed configuration.
 */
const updateFolders = (config) => {
  const _allEntryFolders = getAllEntryFolders(config);
  const _allAssetFolders = getAllAssetFolders(config, [...collectors.mediaFields]);

  // `getCollection` depends on `allAssetFolders`
  allEntryFolders.current = _allEntryFolders;
  allAssetFolders.current = _allAssetFolders;

  if (prefs.devModeEnabled) {
    // eslint-disable-next-line no-console
    console.info('allEntryFolders', _allEntryFolders);
    // eslint-disable-next-line no-console
    console.info('allAssetFolders', _allAssetFolders);
  }
};

/**
 * Raw configuration loaded from the configuration file(s) and given with `CMS.init()`, before a
 * private configuration file is merged into it.
 * @type {Record<string, any> | undefined}
 */
let publicRawConfig = undefined;

/**
 * Get the raw configuration loaded from the configuration file(s) and given with `CMS.init()`,
 * without the private configuration file.
 * @returns {Record<string, any> | undefined} Raw configuration, or `undefined` if it hasn’t been
 * loaded.
 */
export const getPublicRawConfig = () => publicRawConfig;

/**
 * Empty the collectors before a configuration is loaded, so nothing found in an earlier one is
 * reported.
 */
const resetCollectors = () => {
  Object.assign(collectors, {
    errors: new Set(),
    warnings: new Set(),
    mediaFields: new Set(),
    relationFields: new Set(),
    formatLocales: new Set(),
  });
};

/**
 * Get the errors to show for a configuration that has failed to load: the ones the parser has
 * collected, or the message of the exception. Both are logged to the console.
 * @param {any} ex Exception.
 * @returns {string[]} Error messages.
 */
export const getConfigErrors = (ex) => {
  // eslint-disable-next-line no-console
  console.error(ex, ex.cause);

  return collectors.errors.size
    ? [...collectors.errors]
    : [ex.name === 'Error' ? ex.message : _('config.error.unexpected')];
};

/**
 * Create the exception thrown when a configuration has errors. The errors are collected in
 * `collectors.errors`, which {@link getConfigErrors} shows instead of its message.
 * @returns {Error} Exception.
 */
const createConfigError = () => new Error('Errors found in configuration');

/**
 * Store a raw configuration so it can be used in the configuration viewer. It replaces the one
 * applied before, if any, which may hold the options of a private configuration file.
 * @param {Record<string, any>} rawConfig Raw configuration.
 */
const replaceRawConfig = (rawConfig) => {
  Object.keys(rawCmsConfig).forEach((key) => {
    delete (/** @type {Record<string, any>} */ (rawCmsConfig)[key]);
  });
  Object.assign(rawCmsConfig, rawConfig);
};

/**
 * Log the errors the parser has collected to the console, or the warnings if there are no errors.
 * @returns {boolean} Whether there are errors.
 */
const logCollectedMessages = () => {
  if (collectors.errors.size) {
    collectors.errors.forEach((error) => {
      // eslint-disable-next-line no-console
      console.error(error);
    });

    return true;
  }

  collectors.warnings.forEach((warning) => {
    // eslint-disable-next-line no-console
    console.warn(warning);
  });

  return false;
};

/**
 * Fill in the options of a parsed configuration that the app derives from others, and bring the
 * collection folders to their canonical form.
 * @param {InternalCmsConfig} config Parsed configuration, which is modified in place.
 */
const normalizeConfig = (config) => {
  // Set the site URL for development or production. See also `/src/lib/components/app.svelte`
  config._siteURL =
    config.site_url?.trim() || (DEV ? DEV_SITE_URL : /* v8 ignore next */ window.location.origin);
  // The parser has rejected a `site_url` that isn’t a URL, but the fallback can still be the
  // opaque `null` origin of a `file:` page or a sandboxed frame, which leaves no base for links
  config._baseURL = isURL(config._siteURL) ? new URL(config._siteURL).origin : '';

  // Handle root collection folder variants, particularly for VitePress: `.`, `./` and `/` all
  // mean the root folder. A leading `./` is removed from any other folder, e.g. `./content`
  config.collections?.forEach((collection) => {
    // The JSON schema has checked that `folder` is a string
    if ('folder' in collection) {
      const folder = stripLeadingDotSlash(/** @type {string} */ (collection.folder));

      collection.folder = folder === '/' ? '' : folder;
    }
  });
};

/**
 * Clear the collections, fields and Relation field options resolved from a configuration applied
 * before, e.g. the public part of one whose private configuration file has just been read, which
 * mustn’t be used with a new one.
 */
const clearConfigCaches = () => {
  collectionCacheMap.clear();
  fieldConfigCacheMap.clear();
  optionCacheMap.clear();
};

/**
 * Validate and parse a raw configuration, then make it the current one.
 * See {@link applyRawConfig}, which calls this one call at a time.
 * @param {Record<string, any>} rawConfig Raw configuration.
 * @param {object} [options] Options.
 * @param {boolean} [options.partial] Whether the configuration is the public part of one whose
 * rest is in a private configuration file, which is read once the user has signed in. Only the
 * options needed until then are checked.
 * @throws {Error} When the configuration has errors, which are collected in `collectors.errors`.
 * The current configuration is then unset if it was this one.
 */
const applyRawConfigNow = async (rawConfig, { partial = false } = {}) => {
  resetCollectors();
  replaceRawConfig(rawConfig);

  // The copy is what the app reads, with the template tags in their canonical form, e.g.
  // `{{ slug }}` as `{{slug}}`. The user’s object is kept as it is
  const config = /** @type {InternalCmsConfig} */ (
    await checkConfig(/** @type {CmsConfig} */ (rawConfig), collectors, {
      validateSchema: validateSchemaIfChanged,
      partial,
    })
  );

  if (logCollectedMessages()) {
    throw createConfigError();
  }

  normalizeConfig(config);

  // DateTime field values are parsed and formatted synchronously, so the locales they’re written
  // in have to be ready before the content is loaded. So does the library cleaning the accents of
  // slugs, which are made synchronously as well
  await Promise.all([
    loadDayjsLocales(collectors.formatLocales),
    config.slug?.clean_accents ? loadTransliterator() : undefined,
  ]);

  // The configuration is set before the folders, which are resolved from it
  cmsConfig.current = config;
  clearConfigCaches();
  updateFolders(config);

  // The paths can only be told once they’re resolved to folders, after the parser has run
  checkRootDirPaths({
    config,
    entryFolders: allEntryFolders.current,
    assetFolders: allAssetFolders.current,
    collectors,
  });

  if (collectors.errors.size) {
    cmsConfig.current = undefined;

    throw createConfigError();
  }

  // JSON is serialized far faster than YAML, which takes tens of milliseconds for a configuration
  // with hundreds of collections. A big integer, which a TOML file can hold, is written as text,
  // as `JSON.stringify()` can’t serialize it otherwise
  cmsConfigVersion.current = await getHash(
    JSON.stringify(config, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)),
  );

  // eslint-disable-next-line no-console
  console.debug('CMS configuration:', config);

  if (prefs.devModeEnabled) {
    // eslint-disable-next-line no-console
    console.info('collectors', collectors);
  }
};

/**
 * Settles once the configuration being applied, if any, has been.
 * @type {Promise<unknown>}
 */
let pendingApply = Promise.resolve();

/**
 * Validate and parse a raw configuration, then make it the current one. The calls run one at a
 * time, as they share the collectors, which a second call would otherwise empty while the first is
 * waiting for the schema to be loaded.
 * @param {Record<string, any>} rawConfig Raw configuration.
 * @param {object} [options] Options.
 * @param {boolean} [options.partial] Whether the configuration is the public part of one whose
 * rest is in a private configuration file, which is read once the user has signed in. Only the
 * options needed until then are checked.
 * @returns {Promise<void>} Nothing, once it’s applied.
 * @throws {Error} When the configuration has errors, which are collected in `collectors.errors`.
 * The current configuration is then unset if it was this one.
 */
export const applyRawConfig = (rawConfig, options) => {
  const result = pendingApply.then(() => applyRawConfigNow(rawConfig, options));

  pendingApply = result.catch(() => undefined);

  return result;
};

/**
 * Apply the raw configuration loaded from the configuration file(s) and given with `CMS.init()`. If
 * it points to a private configuration file, only the options needed to sign in are checked.
 * @param {Record<string, any>} rawConfig Raw configuration.
 * @returns {Promise<void>} Nothing, once it’s applied.
 * @throws {Error} When the configuration has errors. See {@link applyRawConfig}.
 */
const applyPublicRawConfig = (rawConfig) =>
  // An invalid path is reported by the parser, rather than as missing collections as well
  applyRawConfig(rawConfig, { partial: typeof rawConfig?.backend?.private_config === 'string' });

/**
 * Configuration specified with manual initialization, if any, kept to load the configuration again
 * with {@link retryCmsConfig}.
 * @type {CmsConfig | undefined}
 */
let manualCmsConfig = undefined;

/**
 * Initialize the CMS configuration state by loading the YAML file and optionally merge the object
 * with one specified with `CMS.init()`. If the configuration points to a private configuration
 * file, only the options needed to sign in are checked: the file is read and merged once the user
 * has signed in.
 * @param {CmsConfig} [manualConfig] Raw configuration specified with manual initialization.
 */
export const initCmsConfig = async (manualConfig) => {
  cmsConfig.current = undefined;
  cmsConfigErrors.current = [];
  cmsConfigUnreachable.current = false;
  manualCmsConfig = manualConfig;
  publicRawConfig = undefined;
  resetCollectors();
  resetConfigSource({ manual: !!manualConfig });

  try {
    // Not a config error but `getHash` below and some other features require a secure context
    if (!window.isSecureContext) {
      throw new Error(_('config.error.no_secure_context'));
    }

    /** @type {any} */
    let rawConfig;
    /** @type {Record<string, any> | undefined} */
    let servedConfig;
    /** @type {Record<string, any> | undefined} */
    let pendingConfig;

    if (manualConfig) {
      if (!isObject(manualConfig)) {
        throw new Error(_('config.error.parse_failed'));
      }

      rawConfig = manualConfig;

      if (rawConfig.load_config_file !== false) {
        rawConfig = merge(await fetchCmsConfig({ manualInit: true }), rawConfig);
      }
    } else {
      servedConfig = await fetchCmsConfig();
      // A change saved with the configuration editor is used until the site serves it
      pendingConfig = await getPendingConfig(getSingleConfigFileSource(), servedConfig);
      rawConfig = pendingConfig ?? servedConfig;
    }

    publicRawConfig = rawConfig;

    try {
      await applyPublicRawConfig(rawConfig);
    } catch (ex) {
      // Something else than an error in the configuration, e.g. a chunk that can’t be loaded
      // offline, fails with the configuration the site serves as well
      if (!pendingConfig || !collectors.errors.size) {
        throw ex;
      }

      // The configuration editor’s checks have missed an error, which the user would be stuck with
      // until the change is deployed; the configuration the site serves is used instead
      // eslint-disable-next-line no-console
      console.error('The saved configuration has errors:', [...collectors.errors], ex);
      await dropFailedPendingConfig();
      publicRawConfig = servedConfig;
      await applyPublicRawConfig(/** @type {Record<string, any>} */ (servedConfig));
    }
  } catch (/** @type {any} */ ex) {
    // While the user is online, a file that can’t be requested is more likely a mistake in the
    // setup, e.g. a file on another origin served without CORS headers, so it’s an error as usual
    if (offline.current && isNetworkError(ex)) {
      // eslint-disable-next-line no-console
      console.error(ex, ex.cause);
      cmsConfigUnreachable.current = true;
    } else {
      cmsConfigErrors.current = getConfigErrors(ex);
    }
  }
};

/**
 * Load the CMS configuration again, after it couldn’t be loaded because the user was offline.
 * @returns {Promise<void>}
 */
export const retryCmsConfig = () => initCmsConfig(manualCmsConfig);
