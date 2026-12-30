import { locale as appLocale, locales as appLocales, dictionary, waitLocale } from '@sveltia/i18n';
import { isObject } from '@sveltia/utils/object';
import { LocalStorage } from '@sveltia/utils/storage';
import equal from 'fast-deep-equal';
import { untrack } from 'svelte';

/**
 * @import { Preferences } from '$lib/types/private';
 */

/**
 * Local storage key for the user preferences. Also used by the i18n service, which reads the
 * language preference synchronously before the preferences below are loaded.
 */
export const PREFS_STORAGE_KEY = 'sveltia-cms.prefs';

/**
 * Preference value that makes the UI follow a browser or system setting instead of an explicit
 * choice. It’s the default for both the theme and the language, the latter also being what the
 * legacy `en` locale value is migrated to.
 */
export const AUTO_PREF_VALUE = 'auto';

/**
 * @type {{ current: { type: string } | undefined }}
 */
export const prefsError = $state({ current: undefined });

/**
 * Current user preferences as reactive state.
 * @type {Preferences}
 */
export const prefs = $state({});

/**
 * Whether the stored locale preference has been applied to the app locale.
 */
let storedLocaleApplied = false;
/**
 * Incremented as each locale switch starts. The strings of a locale fetched from the CDN can arrive
 * after the user has picked another one, so only the latest switch is applied once loaded.
 */
let localeSwitchCount = 0;
/**
 * Language preference whose locale was last applied to the app, e.g. {@link AUTO_PREF_VALUE} or
 * `ja`. A locale picked by the user that fails to load is reverted to it, so `auto` stays `auto`
 * rather than becoming the locale it resolved to.
 * @type {string | undefined}
 */
let appliedLocalePref;

/**
 * Locale that best matches the browser’s language settings, used while the language preference is
 * {@link AUTO_PREF_VALUE} and the site doesn’t ask for another locale. It’s populated by
 * `initAppLocale()` and kept up to date there, so that the UI follows a change to those settings
 * without a page reload.
 * @type {{ current: string | undefined }}
 */
export const navigatorLocale = $state({ current: undefined });

/**
 * Locale the site configuration asks for with the `locale` option, which takes precedence over the
 * browser’s language settings while the language preference is {@link AUTO_PREF_VALUE}. It’s
 * populated by `initAppLocale()`, from the value remembered on the previous visit until the
 * configuration is loaded.
 * @type {{ current: string | undefined }}
 */
export const siteLocale = $state({ current: undefined });

/**
 * Get the locale the UI is meant to be in for the given language preference. Unlike
 * `appLocale.current`, it doesn’t depend on whether the strings have been loaded.
 * @param {string | undefined} localePref Language preference.
 * @returns {string | undefined} Locale code. For {@link AUTO_PREF_VALUE}, the site’s locale, or the
 * browser’s if the site doesn’t ask for one.
 */
export const resolveLocalePref = (localePref) =>
  localePref === AUTO_PREF_VALUE ? (siteLocale.current ?? navigatorLocale.current) : localePref;

/**
 * Whether the stored preferences have been loaded.
 */
let prefsLoaded = false;

/**
 * Read the stored preferences, with the defaults filled in and old values migrated.
 * @returns {Promise<Preferences>} Preferences.
 * @throws {Error} When the storage can’t be read.
 */
const readPrefs = async () => {
  const stored = await LocalStorage.get(PREFS_STORAGE_KEY);
  // Corrupt or foreign data under the key is as good as none
  const _prefs = isObject(stored) ? stored : {};

  _prefs.apiKeys ??= {};
  _prefs.useDraftBackup ??= true;
  _prefs.closeOnSave ??= true;
  _prefs.closeWithEscape ??= true;
  _prefs.underlineLinks ??= true;
  _prefs.devModeEnabled ??= false;
  _prefs.localGitCommits ??= false;
  _prefs.defaultTranslationService ??= 'google';
  _prefs.locale ??= AUTO_PREF_VALUE;

  // Migrate the legacy `en` value, which predates the regional English variants and used to be
  // resolved from the browser’s language settings anyway
  if (_prefs.locale === 'en') {
    _prefs.locale = AUTO_PREF_VALUE;
  }

  // Drop AI providers that aren’t in the format the CMS writes, which would break every AI
  // feature, as the services are built from them
  if ('aiProviders' in _prefs) {
    const providers = Array.isArray(_prefs.aiProviders) ? _prefs.aiProviders : [];

    _prefs.aiProviders = providers
      .filter((provider) => isObject(provider) && typeof provider.vendor === 'string')
      .map((provider) => ({
        ...provider,
        models: (Array.isArray(provider.models) ? provider.models : []).filter(
          (/** @type {any} */ model) => isObject(model) && typeof model.id === 'string',
        ),
      }));
  }

  // Drop the legacy `beta` value, which was used by the removed Beta Features setting
  delete _prefs.beta;

  return _prefs;
};

/**
 * Save the preferences right away, rather than waiting for the effect below, e.g. before telling
 * other tabs to read them. Nothing is written if they haven’t been loaded, as they would take the
 * place of the stored ones.
 */
export const savePrefs = async () => {
  if (!prefsLoaded) {
    return;
  }

  try {
    await LocalStorage.set(PREFS_STORAGE_KEY, $state.snapshot(prefs));
  } catch {
    //
  }
};

/**
 * Replace the preferences with the stored ones, which another tab has changed.
 * @returns {Promise<boolean>} Whether they could be read.
 */
export const reloadPrefs = async () => {
  /** @type {Preferences} */
  let stored;

  try {
    stored = await readPrefs();
  } catch {
    return false;
  }

  Object.keys(prefs)
    .filter((key) => !(key in stored))
    .forEach((key) => {
      delete prefs[/** @type {keyof Preferences} */ (key)];
    });
  Object.assign(prefs, stored);
  prefsLoaded = true;

  return true;
};

$effect.root(() => {
  (async () => {
    prefsError.current = undefined;

    try {
      Object.assign(prefs, await readPrefs());
      prefsLoaded = true;
    } catch {
      prefsError.current = { type: 'permission_denied' };
    }
  })();

  $effect(() => {
    if (!Object.keys(prefs).length) {
      return;
    }

    const snapshot = $state.snapshot(prefs);

    (async () => {
      try {
        if (!equal(snapshot, await LocalStorage.get(PREFS_STORAGE_KEY))) {
          await LocalStorage.set(PREFS_STORAGE_KEY, snapshot);
        }
      } catch {
        //
      }
    })();

    const { theme, underlineLinks = true, devModeEnabled: devMode = false } = prefs;
    const autoTheming = !theme || theme === AUTO_PREF_VALUE;
    const autoTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

    Object.assign(document.documentElement.dataset, {
      theme: autoTheming ? autoTheme : theme,
      autoTheming,
      underlineLinks,
      devMode,
    });
  });

  // Keep this separate from the effect above, so that switching the app locale is not retried
  // whenever an unrelated preference is updated. A retry can be costly, because the strings for a
  // locale that failed to load are fetched from the CDN again.
  $effect(() => {
    const { locale: localePref } = prefs;
    const locale = resolveLocalePref(localePref);

    if (!locale || !appLocales.includes(locale)) {
      return;
    }

    // Don’t track the current locale, which would make this effect re-run on every locale change
    const previousLocale = untrack(() => appLocale.current);
    // Whether the user picked the language, as opposed to the stored preference being applied on
    // startup, or the browser’s language settings or the site’s locale changing. A failed switch is
    // reverted, while a stored preference or an automatic switch is kept, the former so that it can
    // be retried on the next visit, the latter so that the language keeps following the site or
    // the browser
    const switchedByUser = storedLocaleApplied && localePref !== AUTO_PREF_VALUE;

    storedLocaleApplied = true;
    localeSwitchCount += 1;

    const switchCount = localeSwitchCount;

    // Load the strings first if the locale is not bundled with the app, so the UI won’t briefly
    // fall back to the default locale. The loader is registered in `initAppLocale()`.
    waitLocale(locale).then(() => {
      // Another locale has been picked in the meantime, which wins
      if (switchCount !== localeSwitchCount) {
        return;
      }

      if (locale in dictionary) {
        appLocale.set(locale);
        appliedLocalePref = localePref;
      } else if (switchedByUser && previousLocale) {
        // The strings couldn’t be loaded, so keep using the language the user already had instead
        // of falling back to the default locale. Restore the preference that brought it, or the
        // locale itself if none has been applied yet, e.g. when the stored one failed to load too
        prefs.locale = appliedLocalePref ?? previousLocale;
      }
    });
  });
});
