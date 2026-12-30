/* eslint-disable jsdoc/require-param-description */
/* eslint-disable jsdoc/require-returns */
/* eslint-disable jsdoc/require-description */
// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Load the Svelte runtime while the file is collected, so that the cold load doesn’t count against
// the first test’s timeout; each test still imports a fresh copy of the module under test
import 'svelte';

const mockLocalStorage = {
  get: vi.fn(),
  set: vi.fn(),
};

const mockAppLocale = {
  current: '',
  set: vi.fn((/** @type {string} */ locale) => {
    mockAppLocale.current = locale;
  }),
};

const mockWaitLocale = vi.fn(async () => undefined);
/**
 * Loaded locales, keyed by locale code.
 * @type {Record<string, any>}
 */
const mockDictionary = {};

vi.mock('@sveltia/utils/storage', () => ({
  LocalStorage: mockLocalStorage,
}));

vi.mock('fast-deep-equal', () => ({
  default: vi.fn((a, b) => JSON.stringify(a) === JSON.stringify(b)),
}));

vi.mock('@sveltia/i18n', () => ({
  dictionary: mockDictionary,
  locale: mockAppLocale,
  locales: ['en-CA', 'en-GB', 'en-US', 'ja', 'fr'],
  waitLocale: mockWaitLocale,
}));

/** @param {number} [ms] */
const wait = (ms = 50) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

describe('prefs service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalStorage.get.mockResolvedValue({});
    mockAppLocale.current = '';

    // All the locales have their strings loaded unless a test says otherwise
    Object.keys(mockDictionary).forEach((key) => delete mockDictionary[key]);
    ['en-CA', 'en-GB', 'en-US', 'ja', 'fr'].forEach((key) => {
      mockDictionary[key] = {};
    });

    // The happy-dom document is shared by every test in this file, so start each one with a clean
    // `<html>` element instead of replacing the global, which the DOM doesn’t allow
    Object.keys(document.documentElement.dataset).forEach((key) => {
      delete document.documentElement.dataset[key];
    });

    // happy-dom’s `matchMedia` reports no match for `prefers-color-scheme: dark` unless the
    // environment is configured for it, so stub it to control the detected theme
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('should export prefs and prefsError', async () => {
    const module = await import('./prefs.svelte.js');

    expect(module.prefs).toBeDefined();
    expect(module).toHaveProperty('prefsError');
  });

  it('should populate prefs from LocalStorage on init', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'ja' });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    expect(prefs.locale).toBe('ja');
  });

  it('should apply default values when loading from empty storage', async () => {
    mockLocalStorage.get.mockResolvedValue(null);

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    expect(prefs.useDraftBackup).toBe(true);
    expect(prefs.closeOnSave).toBe(true);
    expect(prefs.closeWithEscape).toBe(true);
    expect(prefs.underlineLinks).toBe(true);
    expect(prefs.devModeEnabled).toBe(false);
    expect(prefs.localGitCommits).toBe(false);
    expect(prefs.defaultTranslationService).toBe('google');
    expect(prefs.apiKeys).toEqual({});
    expect(prefs.locale).toBe('auto');
  });

  it('should apply default values when the stored value isn’t an object', async () => {
    mockLocalStorage.get.mockResolvedValue('corrupt');

    const { prefs, prefsError } = await import('./prefs.svelte.js');

    await wait();

    expect(prefsError.current).toBeUndefined();
    expect(prefs.apiKeys).toEqual({});
    expect(prefs.locale).toBe('auto');
  });

  it('should drop the legacy beta value', async () => {
    mockLocalStorage.get.mockResolvedValue({ beta: true });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    expect(prefs).not.toHaveProperty('beta');
  });

  it('should drop AI providers and models that are malformed', async () => {
    mockLocalStorage.get.mockResolvedValue({
      aiProviders: [
        null,
        { vendor: 1 },
        { vendor: 'openai', models: [{ id: 'a' }, null, { id: 2 }] },
        { vendor: 'customendpoint', name: 'X' },
      ],
    });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    expect(prefs.aiProviders).toEqual([
      { vendor: 'openai', models: [{ id: 'a' }] },
      { vendor: 'customendpoint', name: 'X', models: [] },
    ]);
  });

  it('should drop AI providers that aren’t a list', async () => {
    mockLocalStorage.get.mockResolvedValue({ aiProviders: {} });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    expect(prefs.aiProviders).toEqual([]);
  });

  it('should set app locale when valid locale is loaded', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'ja' });

    await import('./prefs.svelte.js');

    await wait();

    expect(mockAppLocale.current).toEqual('ja');
  });

  it('should load the locale strings before setting the app locale', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'ja' });

    await import('./prefs.svelte.js');

    await wait();

    expect(mockWaitLocale).toHaveBeenCalledWith('ja');
    expect(mockWaitLocale.mock.invocationCallOrder[0]).toBeLessThan(
      mockAppLocale.set.mock.invocationCallOrder[0],
    );
  });

  it('should not reload the locale strings when an unrelated preference is updated', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'ja' });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    expect(mockWaitLocale).toHaveBeenCalledTimes(1);
    mockWaitLocale.mockClear();
    mockAppLocale.set.mockClear();

    prefs.devModeEnabled = true;

    await wait();

    // Retrying can be costly, as the strings for a locale that failed to load are fetched again
    expect(mockWaitLocale).not.toHaveBeenCalled();
    expect(mockAppLocale.set).not.toHaveBeenCalled();
  });

  it('should revert to the previous locale when a switch fails', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'ja' });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    expect(mockAppLocale.current).toEqual('ja');

    // The strings for the newly selected locale can’t be loaded
    delete mockDictionary.fr;
    prefs.locale = 'fr';

    await wait();

    expect(mockAppLocale.set).not.toHaveBeenCalledWith('fr');
    expect(prefs.locale).toBe('ja');
    expect(mockAppLocale.current).toBe('ja');
  });

  it('should revert to the automatic preference when a switch from it fails', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'auto' });

    const { prefs, navigatorLocale } = await import('./prefs.svelte.js');

    navigatorLocale.current = 'ja';

    await wait();

    expect(mockAppLocale.current).toEqual('ja');

    delete mockDictionary.fr;
    prefs.locale = 'fr';

    await wait();

    // Reverting to the locale it resolved to would stop following the browser for good
    expect(prefs.locale).toBe('auto');
    expect(mockAppLocale.current).toBe('ja');
  });

  it('should revert to the active locale when no preference has been applied yet', async () => {
    // The stored preference failed to load on startup, so the locale set by `initAppLocale()` is
    // the one in use
    mockAppLocale.current = 'en-US';
    delete mockDictionary.fr;
    delete mockDictionary['en-GB'];
    mockLocalStorage.get.mockResolvedValue({ locale: 'fr' });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    prefs.locale = 'en-GB';

    await wait();

    expect(prefs.locale).toBe('en-US');
  });

  it('should not let a slow locale load override a locale picked later', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'ja' });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    /** @type {() => void} */
    let resolveFrench = () => undefined;

    // The French strings are fetched from the CDN, while English ones are bundled
    mockWaitLocale.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          /** Finish loading the French strings. */
          resolveFrench = () => resolve(undefined);
        }),
    );
    prefs.locale = 'fr';
    await wait();
    prefs.locale = 'en-US';
    await wait();

    expect(mockAppLocale.current).toBe('en-US');

    resolveFrench();
    await wait();

    expect(mockAppLocale.current).toBe('en-US');
    expect(prefs.locale).toBe('en-US');
  });

  it('should keep the stored locale when its strings cannot be loaded on startup', async () => {
    // `initAppLocale()` has already set the initial locale by the time the stored preference is
    // applied, so there is a “previous” locale that must not be persisted here
    mockAppLocale.current = 'en-US';
    delete mockDictionary.fr;
    mockLocalStorage.get.mockResolvedValue({ locale: 'fr' });

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    expect(mockAppLocale.set).not.toHaveBeenCalled();
    // The preference is kept as is, so that it can be retried on the next visit
    expect(prefs.locale).toBe('fr');
  });

  it('should not set app locale when invalid locale is loaded', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'zz' });

    await import('./prefs.svelte.js');

    await wait();

    expect(mockWaitLocale).not.toHaveBeenCalled();
    expect(mockAppLocale.set).not.toHaveBeenCalled();
  });

  it('should migrate legacy locale "en" to the automatic preference', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'en' });

    const { prefs, navigatorLocale } = await import('./prefs.svelte.js');

    navigatorLocale.current = 'en-GB';

    await wait();

    expect(prefs.locale).toBe('auto');
    expect(mockAppLocale.current).toEqual('en-GB');
  });

  it('should follow the browser language when the preference is automatic', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'auto' });

    const { navigatorLocale } = await import('./prefs.svelte.js');

    navigatorLocale.current = 'ja';

    await wait();

    expect(mockWaitLocale).toHaveBeenCalledWith('ja');
    expect(mockAppLocale.current).toEqual('ja');
  });

  it('should wait for the browser language to be resolved', async () => {
    // `initAppLocale()` populates `navigatorLocale`, which may not have happened yet
    mockLocalStorage.get.mockResolvedValue({ locale: 'auto' });

    await import('./prefs.svelte.js');

    await wait();

    expect(mockWaitLocale).not.toHaveBeenCalled();
    expect(mockAppLocale.set).not.toHaveBeenCalled();
  });

  it('should switch the app locale when the browser language settings change', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'auto' });

    const { prefs, navigatorLocale } = await import('./prefs.svelte.js');

    navigatorLocale.current = 'ja';

    await wait();

    expect(mockAppLocale.current).toEqual('ja');

    navigatorLocale.current = 'fr';

    await wait();

    expect(mockAppLocale.current).toEqual('fr');
    // The preference itself is untouched, so the UI keeps following the browser
    expect(prefs.locale).toBe('auto');
  });

  it('should keep the automatic preference when a switch fails', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'auto' });

    const { prefs, navigatorLocale } = await import('./prefs.svelte.js');

    navigatorLocale.current = 'ja';

    await wait();

    // The strings for the newly detected locale can’t be loaded
    delete mockDictionary.fr;
    navigatorLocale.current = 'fr';

    await wait();

    expect(mockAppLocale.set).not.toHaveBeenCalledWith('fr');
    // Reverting to the previously active locale would silently turn the automatic mode off
    expect(prefs.locale).toBe('auto');
    expect(mockAppLocale.current).toBe('ja');
  });

  it('should set app locale when prefs.locale is mutated directly', async () => {
    mockLocalStorage.get.mockResolvedValue({});

    const { prefs } = await import('./prefs.svelte.js');

    await wait();
    mockAppLocale.set.mockClear();

    prefs.locale = 'fr';

    await wait();

    expect(mockAppLocale.current).toEqual('fr');
  });

  it('should prefer the site locale over the browser language when automatic', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'auto' });

    const { navigatorLocale, siteLocale } = await import('./prefs.svelte.js');

    navigatorLocale.current = 'ja';
    siteLocale.current = 'fr';

    await wait();

    expect(mockAppLocale.current).toBe('fr');

    // The site stops asking for a locale
    siteLocale.current = undefined;

    await wait();

    expect(mockAppLocale.current).toBe('ja');
  });

  it('should apply a site locale that becomes known after the preferences', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'auto' });

    const { navigatorLocale, siteLocale } = await import('./prefs.svelte.js');

    navigatorLocale.current = 'ja';

    await wait();

    expect(mockAppLocale.current).toBe('ja');

    siteLocale.current = 'fr';

    await wait();

    expect(mockAppLocale.current).toBe('fr');
  });

  it('should prefer the language the user picked over the site locale', async () => {
    mockLocalStorage.get.mockResolvedValue({ locale: 'ja' });

    const { siteLocale, resolveLocalePref } = await import('./prefs.svelte.js');

    siteLocale.current = 'fr';

    await wait();

    expect(mockAppLocale.current).toBe('ja');
    expect(resolveLocalePref('ja')).toBe('ja');
    expect(resolveLocalePref('auto')).toBe('fr');
  });

  it('should use dark theme when system prefers dark mode', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true })),
    );

    mockLocalStorage.get.mockResolvedValue({ theme: 'auto' });

    await import('./prefs.svelte.js');

    await wait();

    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('should use light theme when system prefers light mode', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false })),
    );

    mockLocalStorage.get.mockResolvedValue({ theme: 'auto' });

    await import('./prefs.svelte.js');

    await wait();

    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('should use an explicit theme without auto-detection', async () => {
    mockLocalStorage.get.mockResolvedValue({ theme: 'dark' });

    await import('./prefs.svelte.js');

    await wait();

    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('should set prefsError on LocalStorage.get failure', async () => {
    mockLocalStorage.get.mockRejectedValue(new Error('Permission denied'));

    const module = await import('./prefs.svelte.js');

    await wait();

    expect(module.prefsError.current).toEqual({ type: 'permission_denied' });
  });

  it('should save prefs to LocalStorage when changed', async () => {
    mockLocalStorage.get.mockResolvedValue({});
    mockLocalStorage.set.mockResolvedValue(undefined);

    const { prefs } = await import('./prefs.svelte.js');

    await wait();
    mockLocalStorage.set.mockClear();
    mockLocalStorage.get.mockResolvedValue({ devModeEnabled: false });

    prefs.devModeEnabled = true;

    await wait();

    expect(mockLocalStorage.set).toHaveBeenCalled();
  });

  it('should handle LocalStorage.set failure gracefully', async () => {
    mockLocalStorage.get.mockResolvedValue({});
    mockLocalStorage.set.mockRejectedValue(new Error('Storage error'));

    const { prefs } = await import('./prefs.svelte.js');

    await wait();

    prefs.devModeEnabled = true;

    // Should not throw
    await expect(wait()).resolves.toBeUndefined();
  });

  it('should save the preferences right away, once loaded', async () => {
    /** @type {(value: any) => void} */
    let load = () => undefined;

    mockLocalStorage.get.mockReturnValueOnce(
      new Promise((resolve) => {
        load = resolve;
      }),
    );

    const { prefs, savePrefs } = await import('./prefs.svelte.js');

    await savePrefs();
    expect(mockLocalStorage.set).not.toHaveBeenCalled();

    load({ theme: 'dark' });
    await wait();
    mockLocalStorage.set.mockClear();
    await savePrefs();
    expect(mockLocalStorage.set).toHaveBeenCalledWith(
      'sveltia-cms.prefs',
      expect.objectContaining({ theme: prefs.theme }),
    );

    mockLocalStorage.set.mockRejectedValueOnce(new Error('Quota'));
    await expect(savePrefs()).resolves.toBeUndefined();
  });

  it('should replace the preferences with the stored ones', async () => {
    mockLocalStorage.get.mockResolvedValue({
      apiKeys: { google: 'key' },
      logins: { cloud: 'me' },
    });

    const { prefs, reloadPrefs } = await import('./prefs.svelte.js');

    await wait();
    mockLocalStorage.get.mockResolvedValue({ apiKeys: {}, theme: 'light' });

    await expect(reloadPrefs()).resolves.toBe(true);
    expect(prefs.apiKeys).toEqual({});
    expect(prefs.theme).toBe('light');
    expect(prefs).not.toHaveProperty('logins');

    mockLocalStorage.get.mockRejectedValue(new Error('SecurityError'));
    await expect(reloadPrefs()).resolves.toBe(false);
    expect(prefs.theme).toBe('light');
  });
});
