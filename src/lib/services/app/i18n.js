import {
  addMessages,
  locale as appLocale,
  getLocaleFromNavigator,
  init,
  register,
} from '@sveltia/i18n';
import { strings as componentStrings } from '@sveltia/ui';
import defaultComponentStrings from '@sveltia/ui/locales/en-US.yaml';
import { getPathInfo } from '@sveltia/utils/file';
import { LocalStorage } from '@sveltia/utils/storage';

// A build leaves out the strings only a chunk needs, which the chunk registers
import defaultLocaleStrings from '$lib/locales/en-US.yaml?main';
import { UNPKG_BASE_URL, version } from '$lib/services/app';
import { APP_LOCALES, resolveSiteLocale } from '$lib/services/app/locales';
import { PUBLISHED_LOCALE_LOADERS } from '$lib/services/app/published-locales';
import { cmsConfig } from '$lib/services/config/state';
import { navigatorLocale, PREFS_STORAGE_KEY, siteLocale } from '$lib/services/user/prefs.svelte';
import {
  createDerivedState,
  createRawState,
  createRootEffect,
} from '$lib/services/utils/state.svelte';

/**
 * Default application locale. This is the only locale bundled with the app; the strings for the
 * other locales are loaded from the CDN on demand.
 */
const DEFAULT_APP_LOCALE = 'en-US';

/**
 * Get the application locale that best matches the browser’s language settings. The negotiation
 * itself is done by `sveltia-i18n`, which tries the user’s preferred languages in order and matches
 * them by language and script, so a locale written in another script is never offered, e.g.
 * Simplified Chinese (`zh-CN`) to a reader of Traditional Chinese (`zh-TW`). Where several of our
 * locales match equally well, it picks the region CLDR considers most likely, so a browser asking
 * for a bare `en` gets `en-US` rather than `en-CA` or `en-GB`.
 * @returns {string} Locale code, falling back to {@link DEFAULT_APP_LOCALE} when none of the
 * preferred languages is available. `getLocaleFromNavigator()` returns the first preferred language
 * as is in that case, which the app can’t activate.
 */
export const getNavigatorLocale = () => {
  const locale = getLocaleFromNavigator();

  return locale && APP_LOCALES.includes(locale) ? locale : DEFAULT_APP_LOCALE;
};

/**
 * Base URL for the JSON locale files published to the UNPKG CDN. These files are generated at build
 * time by the `generate-extra-files` Vite plugin.
 */
const REMOTE_LOCALES_BASE_URL = `${UNPKG_BASE_URL}@${version}/locales`;
/**
 * How long to wait for a remote locale file, in milliseconds. If the CDN is slow or unreachable, we
 * give up rather than blocking the app, and the strings fall back to {@link DEFAULT_APP_LOCALE}.
 */
const REMOTE_LOCALE_FETCH_TIMEOUT = 5000;
/**
 * Local storage key for the cached locale strings. Only one locale is cached at a time, given that
 * users rarely switch languages.
 */
const LOCALE_CACHE_KEY = 'sveltia-cms.locale';
/**
 * Local storage key remembering the locale the site configuration asks for, with the `locale`
 * option. The configuration is loaded asynchronously, after the app has started, so without this
 * the UI would be shown in the browser’s language first on every visit.
 */
const SITE_LOCALE_STORAGE_KEY = 'sveltia-cms.site-locale';
/**
 * Strings for the locales loaded during the session, keyed with the locale code. The `dictionary`
 * of `sveltia-i18n` holds compiled `Intl.MessageFormat` objects rather than the original strings,
 * so we keep our own copy to be able to update the cache later.
 * @type {Map<string, Record<string, any>>}
 */
const loadedLocaleStrings = new Map();

/**
 * Locale being loaded from the CDN, if any. Bundled locales are switched instantly, so this is only
 * set while a remote locale file is being fetched.
 * @type {{ current: string | undefined }}
 */
export const appLocaleLoading = createRawState();

/**
 * Locale that couldn’t be loaded from the CDN, if any. A new object is stored for each failure, so
 * that retrying the same locale still triggers a new notification.
 * @type {{ current: { locale: string } | undefined }}
 */
export const appLocaleLoadError = createRawState();

/**
 * Number formatter for the application locale, used to show counts such as the number of entries
 * or assets in a folder. It’s shared, so every row of a long list doesn’t create its own, and it’s
 * replaced when the locale changes.
 */
export const appNumberFormatter = createDerivedState(() => Intl.NumberFormat(appLocale.current));

/**
 * Whether the strings loaded for a locale are cached in the local storage. The cache saves a CDN
 * request on the next visit; the npm build loads them from a chunk of the consumer’s app instead,
 * which the browser caches anyway, so the copy would only take up the site’s storage quota.
 * @returns {boolean} Result.
 */
const isLocaleCacheEnabled = () => !import.meta.env.NPM_BUILD;

/**
 * Get the cached strings for the given locale from the local storage. The cache is discarded when
 * the locale or the app version doesn’t match, as the strings can change with each release.
 * @param {string} locale Locale code.
 * @returns {Promise<Record<string, any> | undefined>} Strings, or `undefined` if the cache is
 * unavailable, empty, stale or disabled.
 */
const getCachedLocaleStrings = async (locale) => {
  if (!isLocaleCacheEnabled()) {
    return undefined;
  }

  try {
    const { _locale, _version, ...strings } = (await LocalStorage.get(LOCALE_CACHE_KEY)) ?? {};

    if (_locale === locale && _version === version && Object.keys(strings).length) {
      return strings;
    }
  } catch {
    // The local storage may be unavailable, e.g. when cookies are blocked
  }

  return undefined;
};

/**
 * Cache the strings for the given locale in the local storage, overwriting the previously cached
 * locale, if any.
 * @param {string} locale Locale code.
 * @param {Record<string, any>} strings Strings.
 */
const cacheLocaleStrings = async (locale, strings) => {
  if (!isLocaleCacheEnabled()) {
    return;
  }

  try {
    await LocalStorage.set(LOCALE_CACHE_KEY, { _locale: locale, _version: version, ...strings });
  } catch {
    // The local storage may be unavailable or the quota may be exceeded
  }
};

/**
 * Discard the cached strings, whichever locale they belong to.
 */
const deleteCachedLocaleStrings = async () => {
  try {
    await LocalStorage.delete(LOCALE_CACHE_KEY);
  } catch {
    // The local storage may be unavailable
  }
};

/**
 * Load the strings for the given locale in the npm build, from the JSON file published with the
 * package, which the other builds fetch from the CDN. The consumer’s bundler emits each file as a
 * chunk loaded on demand.
 * @param {string} locale Locale code, one of {@link APP_LOCALES}.
 * @returns {Promise<Record<string, any>>} Strings.
 */
const loadPublishedLocaleStrings = async (locale) =>
  (await PUBLISHED_LOCALE_LOADERS[locale]()).default;

/**
 * Fetch the strings for the given locale from the CDN, or load them from the package in the npm
 * build. The remote JSON files already contain the Sveltia UI strings under the `_sui` key, so no
 * merge is needed here.
 * @param {string} locale Locale code.
 * @returns {Promise<Record<string, any>>} Strings.
 * @throws {Error} When the file cannot be fetched within {@link REMOTE_LOCALE_FETCH_TIMEOUT}.
 */
const fetchLocaleStrings = async (locale) => {
  if (import.meta.env.NPM_BUILD) {
    return loadPublishedLocaleStrings(locale);
  }

  const response = await fetch(`${REMOTE_LOCALES_BASE_URL}/${locale}.json`, {
    signal: AbortSignal.timeout(REMOTE_LOCALE_FETCH_TIMEOUT),
  });

  if (!response.ok) {
    throw new Error(`Failed to load the ${locale} locale strings`, { cause: response });
  }

  return response.json();
};

/**
 * Load the strings for the given locale, from the local storage cache if possible, or from the CDN
 * otherwise. A cache hit is instant, so no loading notification is shown in that case.
 * @param {string} locale Locale code.
 * @returns {Promise<Record<string, any>>} Strings.
 * @throws {Error} When the strings cannot be fetched.
 */
const loadLocaleStrings = async (locale) => {
  const cachedStrings = await getCachedLocaleStrings(locale);

  if (cachedStrings) {
    loadedLocaleStrings.set(locale, cachedStrings);

    return cachedStrings;
  }

  appLocaleLoading.current = locale;

  try {
    const strings = await fetchLocaleStrings(locale);

    loadedLocaleStrings.set(locale, strings);
    await cacheLocaleStrings(locale, strings);

    return strings;
  } catch (ex) {
    // Let the caller know about the failure, then rethrow so that `sveltia-i18n` falls back to the
    // default locale
    appLocaleLoadError.current = { locale };
    throw ex;
  } finally {
    // Another locale may have started loading in the meantime, whose notice stays
    if (appLocaleLoading.current === locale) {
      appLocaleLoading.current = undefined;
    }
  }
};

/**
 * Update the local storage cache so that it holds the strings for the given locale, or no strings
 * at all if the locale is bundled with the app. `sveltia-i18n` calls a registered loader only once
 * per locale, so switching back to a language already used earlier in the session doesn’t go
 * through {@link loadLocaleStrings} again, leaving the cache pointing at another locale. Without
 * this, the strings would be fetched from the CDN again on the next visit.
 * @param {string} locale Locale code.
 */
export const updateLocaleCache = async (locale) => {
  const strings = loadedLocaleStrings.get(locale);

  if (!strings) {
    // The {@link DEFAULT_APP_LOCALE} strings are bundled with the app, so the cache is useless once
    // the user switches back to that locale. It’s only discarded after another locale has been
    // active in this session, so that a cache left by a previous session survives a startup where
    // the requested locale couldn’t be loaded and the app fell back to the default one.
    if (locale === DEFAULT_APP_LOCALE && loadedLocaleStrings.size) {
      await deleteCachedLocaleStrings();
    }

    // Anything else is a locale whose loader is still running; that loader caches the strings once
    // it’s done
    return;
  }

  // Avoid a redundant write when the cache is already up to date, e.g. right after a CDN fetch
  if (await getCachedLocaleStrings(locale)) {
    return;
  }

  await cacheLocaleStrings(locale, strings);
};

/**
 * Get the language preference stored in the local storage, if it points at an available locale.
 *
 * The preference is read here rather than taken from `prefs`, because the preferences are loaded
 * asynchronously and are therefore still empty when the app starts. Falling back to the browser’s
 * language in the meantime would activate a locale the user never asked for, fetch its strings from
 * the CDN, cache them, and then have {@link updateLocaleCache} overwrite or discard that cache once
 * the preference is finally applied — repeating on every visit. The `LocalStorage` wrapper is
 * `async`, but the underlying Web Storage API is synchronous, so the value is available right away.
 * @returns {string | undefined} Locale code, or `undefined` if there’s no usable preference.
 */
const getStoredLocale = () => {
  try {
    const { locale } = JSON.parse(globalThis.localStorage.getItem(PREFS_STORAGE_KEY) || '{}') ?? {};

    // Ignore anything that’s not an available locale: the default `auto` value, which is resolved
    // from the site’s locale or the browser’s language settings below, a locale that’s no longer
    // available, as well as the legacy `en` value, which is migrated once the preferences are
    // loaded
    return APP_LOCALES.includes(locale) ? locale : undefined;
  } catch {
    // The local storage may be unavailable, e.g. when cookies are blocked, or the stored data may
    // be corrupt
    return undefined;
  }
};

/**
 * Get the site locale remembered in the local storage from a previous visit. It’s read
 * synchronously for the same reason as {@link getStoredLocale}.
 * @returns {string | undefined} Locale code, or `undefined` if there’s none or it’s no longer
 * available.
 */
const getStoredSiteLocale = () => {
  try {
    const locale = JSON.parse(globalThis.localStorage.getItem(SITE_LOCALE_STORAGE_KEY) ?? 'null');

    return APP_LOCALES.includes(locale) ? locale : undefined;
  } catch {
    // The local storage may be unavailable, or the stored data may be corrupt
    return undefined;
  }
};

/**
 * Remember the site locale for the next visit, or forget it if the configuration no longer asks for
 * one.
 * @param {string | undefined} locale Locale code.
 */
const storeSiteLocale = async (locale) => {
  try {
    if (locale) {
      await LocalStorage.set(SITE_LOCALE_STORAGE_KEY, locale);
    } else {
      await LocalStorage.delete(SITE_LOCALE_STORAGE_KEY);
    }
  } catch {
    // The local storage may be unavailable or the quota may be exceeded
  }
};

/**
 * Register the strings bundled with the app, those of the {@link DEFAULT_APP_LOCALE}.
 */
const addDefaultLocaleStrings = () => {
  addMessages(DEFAULT_APP_LOCALE, {
    ...defaultLocaleStrings,
    _sui: defaultComponentStrings,
  });
};

/**
 * Activate the {@link DEFAULT_APP_LOCALE}, unless a locale is active already, so that messages can
 * be shown while the app isn’t running, e.g. by `CMS.validateContent()` in a script. Unlike
 * {@link initAppLocale}, it neither reads the user’s preference nor loads anything.
 */
export const initDefaultAppLocale = () => {
  if (appLocale.current) {
    return;
  }

  addDefaultLocaleStrings();
  init({ fallbackLocale: DEFAULT_APP_LOCALE, initialLocale: DEFAULT_APP_LOCALE });
};

/**
 * Load strings and initialize the locales. The Sveltia CMS strings are merged with the Sveltia UI
 * strings, the latter being prefixed with `_sui` to avoid collision. Only the
 * {@link DEFAULT_APP_LOCALE} strings are bundled with the app to keep the bundle size small. The
 * other locales are registered without strings, and those strings are fetched from the CDN once the
 * locale is first used. During development, all the locales are bundled instead, so that new
 * translations can be tested without publishing them.
 * @see https://github.com/sveltia/sveltia-i18n
 * @see https://vitejs.dev/guide/features.html#glob-import
 */
export const initAppLocale = () => {
  if (import.meta.env.DEV) {
    // YAML files are transformed into JS objects by the `yamlToJS` Vite plugin at build time
    const modules = import.meta.glob('$lib/locales/*.yaml', { eager: true, import: 'default' });

    const localeStrings = Object.fromEntries(
      Object.entries(modules).map(([path, content]) => [
        getPathInfo(path).filename,
        /** @type {Record<string, any>} */ (content),
      ]),
    );

    // Add the default locale first, just like the production branch below, so that both branches
    // register in the same order and negotiate identically. Which variant a browser language
    // without a region resolves to, e.g. `en` → `en-US`, is decided by `sveltia-i18n` from CLDR
    // data; registration order only breaks the ties CLDR has no opinion on.
    [
      DEFAULT_APP_LOCALE,
      ...Object.keys(localeStrings).filter((locale) => locale !== DEFAULT_APP_LOCALE),
    ].forEach((locale) => {
      addMessages(locale, {
        ...localeStrings[locale],
        _sui: componentStrings[locale] ?? {},
      });
    });
  } else {
    addDefaultLocaleStrings();

    APP_LOCALES.filter((locale) => locale !== DEFAULT_APP_LOCALE).forEach((locale) => {
      // Register the locale without strings so it’s listed in the language switcher; the strings
      // are loaded lazily when the locale is activated with `waitLocale()` or `locale.set()`
      register(locale, () => loadLocaleStrings(locale));
    });
  }

  navigatorLocale.current = getNavigatorLocale();

  // Follow the browser’s language settings, which the user can change without reloading the page.
  // The listener lives as long as the app, so it’s never removed.
  window.addEventListener('languagechange', () => {
    navigatorLocale.current = getNavigatorLocale();
  });

  // Until the configuration is loaded, assume it still asks for the locale it did last time
  siteLocale.current = getStoredSiteLocale();

  // `init()` triggers the loader for the initial locale, but we don’t wait for it: the app is
  // rendered with the default locale strings, which are always bundled, then switches to the
  // requested locale as soon as its strings are loaded
  init({
    fallbackLocale: DEFAULT_APP_LOCALE,
    initialLocale: getStoredLocale() ?? siteLocale.current ?? navigatorLocale.current,
  });

  // Apply the `locale` option of the configuration once it’s loaded, and whenever it changes
  createRootEffect(() => {
    const config = cmsConfig.current;

    // Keep the current value while the configuration is being loaded or couldn’t be loaded
    if (!config) {
      return;
    }

    // The public part of a configuration may leave the option to the private configuration file
    if (config._partial && config.locale === undefined) {
      return;
    }

    // Don’t read the state back after writing it, which would run the effect a second time
    const locale = resolveSiteLocale(config.locale);

    siteLocale.current = locale;
    storeSiteLocale(locale);
  });

  // Keep the cache in sync with the active locale, including when the language is switched with the
  // app settings. The effect lives as long as the app, so it’s never stopped.
  createRootEffect(() => {
    updateLocaleCache(appLocale.current);
  });
};
