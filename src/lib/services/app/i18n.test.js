import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Load the module graph, including the locale files globbed in development, while the file is
// collected, so that it doesn’t count against the first test’s timeout
import './i18n.js';

// Simplified locale data used by the locale module mocks
const mockEnData = vi.hoisted(() => ({ hello: 'Hello', world: 'World' }));
const mockJaData = vi.hoisted(() => ({ hello: 'こんにちは', world: '世界' }));
// Sveltia UI strings for the default locale, statically imported from the package in production
const mockDefaultComponentStrings = vi.hoisted(() => ({ button: 'Button (bundled)' }));

/** @type {Record<string, Record<string, string> | undefined>} */
const mockComponentStrings = vi.hoisted(() => ({
  'en-CA': { button: 'Button' },
  'en-GB': { button: 'Button (UK)' },
  'en-US': { button: 'Button (US)' },
  ja: { button: 'ボタン' },
}));

// Mock all dependencies first
const mockAddMessages = vi.hoisted(() => vi.fn());
const mockInit = vi.hoisted(() => vi.fn());
const mockRegister = vi.hoisted(() => vi.fn());
const mockGetLocaleFromNavigator = vi.hoisted(() => vi.fn());
const mockGetPathInfo = vi.hoisted(() => vi.fn());
const mockLocale = vi.hoisted(() => ({ current: 'en' }));

vi.mock('$lib/locales/en-CA.yaml', () => ({ default: mockEnData }));
vi.mock('$lib/locales/en-GB.yaml', () => ({ default: mockEnData }));
vi.mock('$lib/locales/en-US.yaml', () => ({ default: mockEnData }));
vi.mock('$lib/locales/en-US.yaml?omit=additions', () => ({ default: mockEnData }));
vi.mock('$lib/locales/ja.yaml', () => ({ default: mockJaData }));

vi.mock('@sveltia/i18n', async () => ({
  negotiateLocale: /** @type {any} */ (await vi.importActual('@sveltia/i18n')).negotiateLocale,
  addMessages: mockAddMessages,
  getLocaleFromNavigator: mockGetLocaleFromNavigator,
  init: mockInit,
  locale: mockLocale,
  register: mockRegister,
}));

vi.mock('$lib/services/app', () => ({
  version: '1.2.3',
  UNPKG_BASE_URL: 'https://unpkg.com/@sveltia/cms',
}));

// The tests run outside a browser, where effects don’t run, so the effect is run right away and its
// function is kept, so that a test can run it again as if the locale had changed
const mockEffects = vi.hoisted(() => /** @type {(() => void)[]} */ ([]));

vi.mock('$lib/services/utils/state.svelte', () => ({
  // The value is computed on every read, which a real derived state only does after a change
  createDerivedState: vi.fn((getter) => ({
    /**
     * Get the current value.
     * @returns {any} Value.
     */
    get current() {
      return getter();
    },
  })),
  createRawState: vi.fn((initialValue) => ({ current: initialValue })),
  createRootEffect: vi.fn((fn) => {
    mockEffects.push(fn);
    fn();

    return vi.fn();
  }),
}));

vi.mock('@sveltia/ui', () => ({
  strings: mockComponentStrings,
}));

vi.mock('@sveltia/ui/locales/en-US.yaml', () => ({ default: mockDefaultComponentStrings }));

vi.mock('@sveltia/utils/file', () => ({
  getPathInfo: mockGetPathInfo,
}));

const mockLocalStorage = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }));

vi.mock('@sveltia/utils/storage', () => ({
  LocalStorage: mockLocalStorage,
}));

// Locale matching the browser’s language settings, which lives in the preferences service so that
// the language preference can be applied there
const mockNavigatorLocale = vi.hoisted(() => ({
  current: /** @type {string | undefined} */ (undefined),
}));

const mockSiteLocale = vi.hoisted(() => ({
  current: /** @type {string | undefined} */ (undefined),
}));

const mockCmsConfig = vi.hoisted(() => ({ current: /** @type {any} */ (undefined) }));

vi.mock('$lib/services/config/state', () => ({ cmsConfig: mockCmsConfig }));

vi.mock('$lib/services/user/prefs.svelte', () => ({
  navigatorLocale: mockNavigatorLocale,
  siteLocale: mockSiteLocale,
  PREFS_STORAGE_KEY: 'sveltia-cms.prefs',
}));

// The stored language preference is read straight from the Web Storage API, because the `prefs`
// state is not populated yet when the app starts
const mockWebStorage = { getItem: vi.fn() };

mockWebStorage.getItem.mockReturnValue(null);

/**
 * Store a language preference to be picked up as the initial locale.
 * @param {string | null} locale Locale code, or `null` to store no preference at all.
 */
const setStoredLocale = (locale) => {
  mockWebStorage.getItem.mockReturnValue(locale === null ? null : JSON.stringify({ locale }));
};

/**
 * Set the locale `sveltia-i18n` negotiates from the browser’s language settings. It returns the
 * first preferred language as is when none of them is available.
 * @param {string | undefined} locale Locale code.
 */
const setNavigatorLocale = (locale) => {
  mockGetLocaleFromNavigator.mockReturnValue(locale);
};

// The app listens for `languagechange` on `window`, which doesn’t exist in the Node environment
const mockWindow = { addEventListener: vi.fn() };

/**
 * Simulate a change to the browser’s language settings.
 * @param {string} locale Newly negotiated locale code.
 */
const changeNavigatorLocale = (locale) => {
  setNavigatorLocale(locale);
  mockWindow.addEventListener.mock.calls
    .filter(([type]) => type === 'languagechange')
    .forEach(([, listener]) => listener());
};

describe('i18n', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalStorage.get.mockResolvedValue(undefined);
    mockLocalStorage.set.mockResolvedValue(undefined);
    mockLocalStorage.delete.mockResolvedValue(undefined);
    vi.stubGlobal('localStorage', mockWebStorage);
    setStoredLocale('en-US');
    setNavigatorLocale('en-US');
    mockNavigatorLocale.current = undefined;
    mockSiteLocale.current = undefined;
    mockCmsConfig.current = undefined;
    mockEffects.length = 0;
    vi.stubGlobal('window', mockWindow);
    mockComponentStrings['en-CA'] = { button: 'Button' };
    mockComponentStrings['en-GB'] = { button: 'Button (UK)' };
    mockComponentStrings['en-US'] = { button: 'Button (US)' };
    mockComponentStrings.ja = { button: 'ボタン' };

    // Set up getPathInfo to extract filename correctly
    mockGetPathInfo.mockImplementation((path) => {
      const match = path.match(/([^/]+)\.yaml$/);

      return { filename: match ? match[1] : 'unknown' };
    });
  });

  describe('initAppLocale in development', () => {
    it('should load locale modules and initialize locales', async () => {
      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockAddMessages.mock.calls.map(([locale]) => locale)).toEqual(
        expect.arrayContaining(Object.keys(mockComponentStrings)),
      );
      expect(mockAddMessages).toHaveBeenCalledWith('en-CA', {
        hello: 'Hello',
        world: 'World',
        _sui: { button: 'Button' },
      });
      expect(mockAddMessages).toHaveBeenCalledWith('en-GB', {
        hello: 'Hello',
        world: 'World',
        _sui: { button: 'Button (UK)' },
      });
      expect(mockAddMessages).toHaveBeenCalledWith('en-US', {
        hello: 'Hello',
        world: 'World',
        _sui: { button: 'Button (US)' },
      });
      expect(mockAddMessages).toHaveBeenCalledWith('ja', {
        hello: 'こんにちは',
        world: '世界',
        _sui: { button: 'ボタン' },
      });

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'en-US',
      });
    });

    it('should start with the stored language preference, not the browser language', async () => {
      // The preferences are loaded asynchronously, so reading `prefs.locale` here would always come
      // up empty and the app would start with the browser’s language, load and cache the strings
      // for it, and then throw that cache away once the preference is applied — on every visit
      setStoredLocale('ja');
      setNavigatorLocale('en-CA');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'ja',
      });
    });

    it('should ignore a stored locale that is not available', async () => {
      // `en` is the legacy value, which is migrated once the preferences are loaded
      setStoredLocale('en');
      setNavigatorLocale('en-CA');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'en-CA',
      });
    });

    it('should ignore unreadable stored preferences', async () => {
      mockWebStorage.getItem.mockReturnValue('{ not json');
      setNavigatorLocale('en-CA');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'en-CA',
      });
    });

    it('should ignore an unavailable local storage', async () => {
      mockWebStorage.getItem.mockImplementation(() => {
        throw new DOMException('Access denied', 'SecurityError');
      });
      setNavigatorLocale('en-CA');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'en-CA',
      });
    });

    it('should ignore a stored preference that parses to a non-object value', async () => {
      mockWebStorage.getItem.mockReturnValue('null');
      setNavigatorLocale('en-CA');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'en-CA',
      });
    });

    it('should resolve the automatic language preference against the browser languages', async () => {
      // The same locale is resolved once the preferences are loaded, so the strings fetched and
      // cached here are not thrown away
      setStoredLocale('auto');
      setNavigatorLocale('ja');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'ja',
      });
    });

    it('should keep the browser language up to date for the automatic preference', async () => {
      setStoredLocale('auto');
      setNavigatorLocale('ja');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockNavigatorLocale.current).toBe('ja');

      changeNavigatorLocale('fr');

      expect(mockNavigatorLocale.current).toBe('fr');
    });

    it('should fall back to navigator locale when no stored locale', async () => {
      setStoredLocale(null);
      setNavigatorLocale('ja');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'ja',
      });
    });

    it('should use an empty object when no component strings exist for a locale', async () => {
      mockComponentStrings['en-CA'] = undefined;
      mockComponentStrings['en-GB'] = undefined;
      mockComponentStrings['en-US'] = undefined;
      mockComponentStrings.ja = undefined;

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockAddMessages).toHaveBeenCalledWith('en-CA', {
        hello: 'Hello',
        world: 'World',
        _sui: {},
      });
      expect(mockAddMessages).toHaveBeenCalledWith('en-GB', {
        hello: 'Hello',
        world: 'World',
        _sui: {},
      });
      expect(mockAddMessages).toHaveBeenCalledWith('en-US', {
        hello: 'Hello',
        world: 'World',
        _sui: {},
      });
      expect(mockAddMessages).toHaveBeenCalledWith('ja', {
        hello: 'こんにちは',
        world: '世界',
        _sui: {},
      });
    });

    it('should fall back to en when no stored preference and no navigator locale', async () => {
      setStoredLocale(null);
      setNavigatorLocale(undefined);

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'en-US',
      });
    });

    it('should add the default locale first, so it wins a language without a region', async () => {
      // `sveltia-i18n` negotiates in registration order, so `en` must reach `en-US`, not `en-CA`
      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockAddMessages.mock.calls[0][0]).toBe('en-US');
    });
  });

  describe('initAppLocale in production', () => {
    beforeEach(async () => {
      vi.stubEnv('DEV', false);

      const { appLocaleLoadError } = await import('./i18n.js');

      appLocaleLoadError.current = undefined;
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it('should bundle the default locale only and register loaders for the others', async () => {
      const { APP_LOCALES } = await import('./locales.js');
      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockAddMessages).toHaveBeenCalledTimes(1);
      // The component strings come from the `@sveltia/ui` subpath import, not from `strings`, so
      // that the other locales are not bundled
      expect(mockAddMessages).toHaveBeenCalledWith('en-US', {
        hello: 'Hello',
        world: 'World',
        _sui: mockDefaultComponentStrings,
      });

      expect(mockRegister.mock.calls.map(([locale]) => locale)).toEqual(
        APP_LOCALES.filter((locale) => locale !== 'en-US'),
      );

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: 'en-US',
      });
    });

    it('should fetch the strings from the CDN when a registered loader is called', async () => {
      const strings = { hello: 'こんにちは', _sui: { button: 'ボタン' } };
      // eslint-disable-next-line jsdoc/require-jsdoc
      const mockFetch = vi.fn(async () => ({ ok: true, json: () => Promise.resolve(strings) }));

      vi.stubGlobal('fetch', mockFetch);

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      await expect(loader()).resolves.toEqual(strings);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://unpkg.com/@sveltia/cms@1.2.3/locales/ja.json',
        { signal: expect.any(AbortSignal) },
      );

      // The fetched strings are cached along with the locale and app version
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.locale', {
        _locale: 'ja',
        _version: '1.2.3',
        ...strings,
      });
    });

    it('should load the published strings in the npm build without hitting the CDN', async () => {
      const strings = { hello: 'こんにちは', _sui: { button: 'ボタン' } };
      const mockFetch = vi.fn();

      vi.stubGlobal('fetch', mockFetch);
      vi.stubEnv('NPM_BUILD', 'true');
      // The npm build generates a loader for each locale file published with the package
      vi.doMock('$lib/services/app/published-locales', () => ({
        // eslint-disable-next-line jsdoc/require-jsdoc
        PUBLISHED_LOCALE_LOADERS: { ja: async () => ({ default: strings }) },
      }));
      vi.resetModules();

      try {
        const { initAppLocale } = await import('./i18n.js');

        initAppLocale();

        const [, loader] = /** @type {[string, () => Promise<any>]} */ (
          mockRegister.mock.calls.find(([locale]) => locale === 'ja')
        );

        await expect(loader()).resolves.toEqual(strings);
        expect(mockFetch).not.toHaveBeenCalled();
        // The strings aren’t copied to the local storage, as the browser caches the chunk
        expect(mockLocalStorage.get).not.toHaveBeenCalledWith('sveltia-cms.locale');
        expect(mockLocalStorage.set).not.toHaveBeenCalledWith(
          'sveltia-cms.locale',
          expect.anything(),
        );

        // Nor when the locale is activated again later in the session
        const { updateLocaleCache } = await import('./i18n.js');

        await updateLocaleCache('ja');
        expect(mockLocalStorage.set).not.toHaveBeenCalledWith(
          'sveltia-cms.locale',
          expect.anything(),
        );
      } finally {
        vi.doUnmock('$lib/services/app/published-locales');
      }
    });

    it('should use the cached strings without hitting the CDN', async () => {
      const strings = { hello: 'こんにちは', _sui: { button: 'ボタン' } };
      const mockFetch = vi.fn();

      vi.stubGlobal('fetch', mockFetch);
      mockLocalStorage.get.mockResolvedValue({ _locale: 'ja', _version: '1.2.3', ...strings });

      const { appLocaleLoading, initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      // The metadata is stripped from the returned strings
      await expect(loader()).resolves.toEqual(strings);
      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
      // A cache hit is instant, so no loading notification is shown
      expect(appLocaleLoading.current).toBeUndefined();
    });

    it('should ignore the cache for another locale or app version', async () => {
      const strings = { hello: 'こんにちは' };
      // eslint-disable-next-line jsdoc/require-jsdoc
      const mockFetch = vi.fn(async () => ({ ok: true, json: () => Promise.resolve(strings) }));

      vi.stubGlobal('fetch', mockFetch);

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      // Cached strings for a different locale
      mockLocalStorage.get.mockResolvedValue({ _locale: 'ru', _version: '1.2.3', hello: 'Привет' });
      await expect(loader()).resolves.toEqual(strings);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Cached strings from an older app version
      mockLocalStorage.get.mockResolvedValue({
        _locale: 'ja',
        _version: '1.0.0',
        hello: 'こんにちわ',
      });
      await expect(loader()).resolves.toEqual(strings);
      expect(mockFetch).toHaveBeenCalledTimes(2);

      // Cached metadata without any strings
      mockLocalStorage.get.mockResolvedValue({ _locale: 'ja', _version: '1.2.3' });
      await expect(loader()).resolves.toEqual(strings);
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('should still load the strings when the local storage is unavailable', async () => {
      const strings = { hello: 'こんにちは' };
      // eslint-disable-next-line jsdoc/require-jsdoc
      const mockFetch = vi.fn(async () => ({ ok: true, json: () => Promise.resolve(strings) }));

      vi.stubGlobal('fetch', mockFetch);
      mockLocalStorage.get.mockRejectedValue(new Error('Permission denied'));
      mockLocalStorage.set.mockRejectedValue(new Error('Quota exceeded'));

      const { appLocaleLoadError, initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      await expect(loader()).resolves.toEqual(strings);
      expect(appLocaleLoadError.current).toBeUndefined();
    });

    it('should give up on the CDN request after a timeout', async () => {
      // `AbortSignal.timeout()` is passed to `fetch()`, so the request is aborted on its own
      const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');

      vi.stubGlobal(
        'fetch',
        // eslint-disable-next-line jsdoc/require-jsdoc
        vi.fn(async () => ({ ok: true, json: () => Promise.resolve({}) })),
      );

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      await loader();

      expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Number));
      timeoutSpy.mockRestore();
    });

    it('should report the loading state while the CDN request is in flight', async () => {
      /**
       * Resolver for the pending `fetch()` call.
       * @type {(value: any) => void}
       */
      let resolveFetch = () => undefined;

      vi.stubGlobal(
        'fetch',
        vi.fn(
          () =>
            new Promise((resolve) => {
              resolveFetch = resolve;
            }),
        ),
      );

      const { appLocaleLoading, initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      const promise = loader();

      // The loading state is set once the cache is found to be empty
      await vi.waitFor(() => {
        expect(appLocaleLoading.current).toBe('ja');
      });

      // eslint-disable-next-line jsdoc/require-jsdoc
      resolveFetch({ ok: true, json: () => Promise.resolve({}) });
      await promise;

      expect(appLocaleLoading.current).toBeUndefined();
    });

    it('should keep the loading state of a locale that started loading later', async () => {
      /** @type {Record<string, (value: any) => void>} */
      const resolvers = {};

      vi.stubGlobal(
        'fetch',
        vi.fn(
          (/** @type {string} */ url) =>
            new Promise((resolve) => {
              resolvers[url.includes('/ja.') ? 'ja' : 'other'] = resolve;
            }),
        ),
      );

      const { appLocaleLoading, initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const loaders = Object.fromEntries(
        /** @type {[string, () => Promise<any>][]} */ (mockRegister.mock.calls),
      );

      const otherLocale = Object.keys(loaders).find((locale) => locale !== 'ja');
      const jaPromise = loaders.ja();

      await vi.waitFor(() => {
        expect(appLocaleLoading.current).toBe('ja');
      });

      const otherPromise = loaders[/** @type {string} */ (otherLocale)]();

      await vi.waitFor(() => {
        expect(appLocaleLoading.current).toBe(otherLocale);
      });

      // eslint-disable-next-line jsdoc/require-jsdoc
      resolvers.ja({ ok: true, json: () => Promise.resolve({}) });
      await jaPromise;

      expect(appLocaleLoading.current).toBe(otherLocale);

      // eslint-disable-next-line jsdoc/require-jsdoc
      resolvers.other({ ok: true, json: () => Promise.resolve({}) });
      await otherPromise;

      expect(appLocaleLoading.current).toBeUndefined();
    });

    it('should reset the loading state when the CDN request fails', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: false, status: 404 })),
      );

      const { appLocaleLoading, initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      await expect(loader()).rejects.toThrow();
      expect(appLocaleLoading.current).toBeUndefined();
    });

    it('should report the failure when the CDN request fails', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: false, status: 404 })),
      );

      const { appLocaleLoadError, initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      await expect(loader()).rejects.toThrow('Failed to load the ja locale strings');
      expect(appLocaleLoadError.current).toEqual({ locale: 'ja' });
    });

    it('should report the failure when the CDN request times out', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.reject(new DOMException('The operation timed out', 'TimeoutError'))),
      );

      const { appLocaleLoadError, initAppLocale } = await import('./i18n.js');

      initAppLocale();

      const [, loader] = /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([locale]) => locale === 'ja')
      );

      await expect(loader()).rejects.toThrow('The operation timed out');
      expect(appLocaleLoadError.current).toEqual({ locale: 'ja' });
    });

    it('should not wait for the strings for the initial locale', async () => {
      const { initAppLocale } = await import('./i18n.js');

      // The strings for the default locale are always bundled, so the app can be rendered right
      // away, without waiting for a remote locale file
      expect(initAppLocale()).toBeUndefined();
      expect(mockInit).toHaveBeenCalled();
    });
  });

  describe('getNavigatorLocale', () => {
    // The negotiation itself, including the script matching that keeps `zh-TW` away from `zh-CN`,
    // is `sveltia-i18n`’s job and is tested there

    /**
     * Resolve the locale negotiated by `sveltia-i18n` into one the app can activate.
     * @param {string | undefined} locale Negotiated locale code.
     * @returns {Promise<string>} Locale code.
     */
    const resolve = async (locale) => {
      setNavigatorLocale(locale);

      const { getNavigatorLocale } = await import('./i18n.js');

      return getNavigatorLocale();
    };

    it('should use the negotiated locale when it is available', async () => {
      expect(await resolve('ja')).toBe('ja');
    });

    it('should fall back to the default locale when nothing matched', async () => {
      // `getLocaleFromNavigator()` returns the first preferred language as is in that case
      expect(await resolve('sw-KE')).toBe('en-US');
    });

    it('should fall back to the default locale outside a browser', async () => {
      expect(await resolve(undefined)).toBe('en-US');
    });
  });

  describe('updateLocaleCache', () => {
    /** @type {Record<string, Record<string, string>>} */
    const remoteStrings = {
      ja: { hello: 'こんにちは' },
      ru: { hello: 'Привет' },
    };

    /**
     * Get the loader registered for the given locale.
     * @param {string} locale Locale code.
     * @returns {() => Promise<any>} Loader.
     */
    const getLoader = (locale) =>
      /** @type {[string, () => Promise<any>]} */ (
        mockRegister.mock.calls.find(([code]) => code === locale)
      )[1];

    beforeEach(() => {
      vi.stubEnv('DEV', false);
      // Start with a clean module state, so the strings loaded by the other tests don’t leak in
      vi.resetModules();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (/** @type {string} */ url) => ({
          ok: true,
          // eslint-disable-next-line jsdoc/require-jsdoc
          json: async () => remoteStrings[/** @type {string} */ (url.match(/\/(\w+)\.json$/)?.[1])],
        })),
      );
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it('should cache the strings again when switching back to a locale used earlier', async () => {
      const { initAppLocale, updateLocaleCache } = await import('./i18n.js');

      initAppLocale();

      // The user switches to Japanese, then to Russian; each loader caches the fetched strings
      await getLoader('ja')();
      await getLoader('ru')();

      expect(mockLocalStorage.set).toHaveBeenLastCalledWith('sveltia-cms.locale', {
        _locale: 'ru',
        _version: '1.2.3',
        ...remoteStrings.ru,
      });

      mockLocalStorage.get.mockResolvedValue({
        _locale: 'ru',
        _version: '1.2.3',
        ...remoteStrings.ru,
      });
      mockLocalStorage.set.mockClear();

      // Switching back to Japanese doesn’t call the loader again, because `sveltia-i18n` keeps the
      // strings in memory, but the cache still has to be updated
      await updateLocaleCache('ja');

      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.locale', {
        _locale: 'ja',
        _version: '1.2.3',
        ...remoteStrings.ja,
      });
      // The strings are reused from memory, so the CDN is not hit again
      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    });

    it('should keep the cache in sync with the active locale', async () => {
      const { locale } = await import('@sveltia/i18n');
      const { initAppLocale } = await import('./i18n.js');

      mockEffects.length = 0;
      initAppLocale();

      // The first effect follows the configuration, the second one the app locale
      expect(mockEffects).toHaveLength(2);

      await getLoader('ja')();

      mockLocalStorage.get.mockResolvedValue(undefined);
      mockLocalStorage.set.mockClear();

      // Simulate the user switching to Japanese
      /** @type {any} */ (locale).current = 'ja';
      mockEffects[1]();
      await vi.waitFor(() => {
        expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.locale', {
          _locale: 'ja',
          _version: '1.2.3',
          ...remoteStrings.ja,
        });
      });

      /** @type {any} */ (locale).current = 'en';
    });

    it('should keep the cache intact when the strings are not loaded', async () => {
      const { initAppLocale, updateLocaleCache } = await import('./i18n.js');

      initAppLocale();
      mockLocalStorage.get.mockClear();
      mockLocalStorage.set.mockClear();

      // A locale still being loaded is not cached here; its loader does that once done
      await updateLocaleCache('ja');

      expect(mockLocalStorage.get).not.toHaveBeenCalled();
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
      expect(mockLocalStorage.delete).not.toHaveBeenCalled();
    });

    it('should discard the cache when switching back to the default locale', async () => {
      const { initAppLocale, updateLocaleCache } = await import('./i18n.js');

      initAppLocale();

      await getLoader('ja')();

      // The strings for the default locale are bundled with the app, so the cached Japanese strings
      // are of no use anymore
      await updateLocaleCache('en-US');

      expect(mockLocalStorage.delete).toHaveBeenCalledWith('sveltia-cms.locale');
    });

    it('should keep the cache when the app starts with the default locale', async () => {
      const { initAppLocale, updateLocaleCache } = await import('./i18n.js');

      initAppLocale();

      // The app starts with the browser’s language, and the stored language preference is applied a
      // moment later, so the cached strings for that language must survive
      await updateLocaleCache('en-US');

      expect(mockLocalStorage.delete).not.toHaveBeenCalled();
    });

    it('should keep loading the strings when the cache cannot be discarded', async () => {
      mockLocalStorage.delete.mockRejectedValue(new Error('Permission denied'));

      const { initAppLocale, updateLocaleCache } = await import('./i18n.js');

      initAppLocale();

      await getLoader('ja')();
      await expect(updateLocaleCache('en-US')).resolves.toBeUndefined();
    });

    it('should skip the write when the cache is already up to date', async () => {
      const { initAppLocale, updateLocaleCache } = await import('./i18n.js');

      initAppLocale();

      await getLoader('ja')();

      mockLocalStorage.get.mockResolvedValue({
        _locale: 'ja',
        _version: '1.2.3',
        ...remoteStrings.ja,
      });
      mockLocalStorage.set.mockClear();

      await updateLocaleCache('ja');

      expect(mockLocalStorage.get).toHaveBeenCalledWith('sveltia-cms.locale');
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
    });

    it('should reuse the cached strings when switching back to a locale loaded from the cache', async () => {
      const { initAppLocale, updateLocaleCache } = await import('./i18n.js');

      initAppLocale();

      // Japanese comes from the cache left by a previous session, so the CDN is not hit
      mockLocalStorage.get.mockResolvedValue({
        _locale: 'ja',
        _version: '1.2.3',
        ...remoteStrings.ja,
      });
      await getLoader('ja')();
      expect(globalThis.fetch).not.toHaveBeenCalled();

      // The user then switches to Russian, which overwrites the cache
      await getLoader('ru')();
      mockLocalStorage.get.mockResolvedValue({
        _locale: 'ru',
        _version: '1.2.3',
        ...remoteStrings.ru,
      });
      mockLocalStorage.set.mockClear();

      await updateLocaleCache('ja');

      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.locale', {
        _locale: 'ja',
        _version: '1.2.3',
        ...remoteStrings.ja,
      });
    });
  });

  describe('site locale', () => {
    /**
     * Make both `sveltia-cms.prefs` and the remembered site locale readable from the local storage.
     * @param {object} args Arguments.
     * @param {string} [args.pref] Language preference.
     * @param {string} [args.site] Raw value stored for the site locale.
     */
    const setStorage = ({ pref = 'auto', site }) => {
      mockWebStorage.getItem.mockImplementation((key) => {
        if (key === 'sveltia-cms.site-locale') {
          return site ?? null;
        }

        return JSON.stringify({ locale: pref });
      });
    };

    /**
     * Set the configuration, then run the effect following it again, once the app has started.
     * @param {any} config Configuration, or `undefined` while it isn’t loaded.
     */
    const loadConfig = (config) => {
      mockCmsConfig.current = config;
      mockEffects[0]();
    };

    it.each([
      ['the site locale over the browser’s language', 'auto', '"fa"', 'fa'],
      ['the preference over the site locale', 'ja', '"fa"', 'ja'],
      ['the browser’s language without a site locale', 'auto', undefined, 'en-GB'],
      ['the browser’s language for an unavailable one', 'auto', '"th"', 'en-GB'],
      ['the browser’s language for corrupt data', 'auto', '{ not json', 'en-GB'],
    ])('should start with %s', async (_label, pref, site, expected) => {
      setStorage({ pref, site });
      setNavigatorLocale('en-GB');

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();

      expect(mockInit).toHaveBeenCalledWith({
        fallbackLocale: 'en-US',
        initialLocale: expected,
      });
      expect(mockSiteLocale.current).toBe(site === '"fa"' ? 'fa' : undefined);
    });

    it('should remember the site locale of the configuration', async () => {
      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();
      loadConfig({ locale: 'zh_Hant' });

      expect(mockSiteLocale.current).toBe('zh-TW');
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.site-locale', 'zh-TW');
    });

    it.each([
      ['has no `locale` option', {}],
      ['asks for an unsupported one', { locale: 'th' }],
      ['is partial but asks for an unsupported one', { locale: 'th', _partial: true }],
    ])('should forget the site locale once the configuration %s', async (_label, config) => {
      setStorage({ site: '"fa"' });

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();
      expect(mockSiteLocale.current).toBe('fa');
      loadConfig(config);

      expect(mockSiteLocale.current).toBeUndefined();
      expect(mockLocalStorage.delete).toHaveBeenCalledWith('sveltia-cms.site-locale');
    });

    it.each([
      ['isn’t loaded', undefined],
      ['is the public part of one, without the option', { _partial: true }],
    ])('should keep the site locale while the configuration %s', async (_label, config) => {
      setStorage({ site: '"fa"' });

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();
      loadConfig(config);

      expect(mockSiteLocale.current).toBe('fa');
      expect(mockLocalStorage.delete).not.toHaveBeenCalledWith('sveltia-cms.site-locale');
    });

    it('should follow a change to the configuration', async () => {
      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();
      loadConfig({ locale: 'fr', _partial: true });
      expect(mockSiteLocale.current).toBe('fr');

      loadConfig({ locale: 'ja' });
      expect(mockSiteLocale.current).toBe('ja');
    });

    it('should ignore a storage that can’t be written', async () => {
      mockLocalStorage.set.mockRejectedValue(new Error('Quota exceeded'));

      const { initAppLocale } = await import('./i18n.js');

      initAppLocale();
      loadConfig({ locale: 'fr' });
      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      expect(mockSiteLocale.current).toBe('fr');
    });
  });

  describe('appNumberFormatter', () => {
    it('should format numbers in the application locale', async () => {
      const { locale } = await import('@sveltia/i18n');
      const { appNumberFormatter } = await import('./i18n.js');

      expect(appNumberFormatter.current.format(1234.5)).toBe('1,234.5');

      /** @type {any} */ (locale).current = 'de';
      expect(appNumberFormatter.current.format(1234.5)).toBe('1.234,5');

      /** @type {any} */ (locale).current = 'en';
    });
  });

  describe('initDefaultAppLocale', () => {
    it('activates the default locale with the bundled strings', async () => {
      const { initDefaultAppLocale } = await import('./i18n.js');

      mockLocale.current = '';
      initDefaultAppLocale();

      expect(mockAddMessages).toHaveBeenCalledExactlyOnceWith('en-US', expect.anything());
      expect(mockInit).toHaveBeenCalledExactlyOnceWith({
        fallbackLocale: 'en-US',
        initialLocale: 'en-US',
      });
    });

    it('leaves an active locale as it is', async () => {
      const { initDefaultAppLocale } = await import('./i18n.js');

      mockLocale.current = 'ja';
      initDefaultAppLocale();

      expect(mockAddMessages).not.toHaveBeenCalled();
      expect(mockInit).not.toHaveBeenCalled();
    });
  });
});
