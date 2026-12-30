// @vitest-environment happy-dom

import { LocalStorage } from '@sveltia/utils/storage';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { richTextCheckChunk } from '$lib/services/app/rich-text-check';
import {
  getLoadedURLs,
  getServiceWorkerPath,
  STORAGE_KEY,
  syncServiceWorker,
} from '$lib/services/app/service-worker/registration';
import { settingsChunk } from '$lib/services/app/settings-loader';
import { assetsChunk } from '$lib/services/assets/assets-loader';
import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';

vi.mock('$lib/services/app', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  version: '5.0.0',
}));
vi.mock('$lib/services/config/loader', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getConfigLinks: vi.fn(() => [{ href: '/admin/config.yml' }]),
}));
vi.mock('$lib/services/app/rich-text-check', () => ({ richTextCheckChunk: { load: vi.fn() } }));
vi.mock('$lib/services/app/settings-loader', () => ({ settingsChunk: { load: vi.fn() } }));
vi.mock('$lib/services/assets/assets-loader', () => ({ assetsChunk: { load: vi.fn() } }));
vi.mock('$lib/services/assets/image-tools-loader', () => ({ imageToolsChunk: { load: vi.fn() } }));
vi.mock('@sveltia/utils/storage', () => ({
  LocalStorage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
}));

const WORKER_URL = 'https://example.com/admin/sw.js';
/** @type {any} */
let serviceWorker;
/** @type {any} */
let active;

/**
 * Replace the service worker container of the browser.
 * @param {any} value Container.
 */
const setContainer = (value) => {
  Object.defineProperty(navigator, 'serviceWorker', { value, configurable: true });
};

beforeEach(() => {
  /** @type {any} */ (window).happyDOM.setURL('https://example.com/admin/?code=abc#/collections');
  active = { scriptURL: WORKER_URL, postMessage: vi.fn() };
  serviceWorker = {
    register: vi.fn(async () => undefined),
    getRegistrations: vi.fn(async () => []),
    ready: Promise.resolve({ active }),
  };
  setContainer(serviceWorker);
  vi.stubGlobal('caches', { delete: vi.fn(async () => true) });
  vi.mocked(LocalStorage.get).mockResolvedValue(undefined);
  document.head.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getLoadedURLs()', () => {
  test('lists the page, the configuration files and the parts of the app', () => {
    const script = document.createElement('script');
    const style = document.createElement('link');

    // Not requested, as it’s not in the document until its type is set
    script.type = 'text/plain';
    script.src = 'https://example.com/cms.js';
    style.rel = 'stylesheet';
    style.href = 'https://example.com/preview.css';
    document.head.append(script, document.createElement('script'));
    vi.spyOn(document, 'querySelectorAll').mockReturnValue(/** @type {any} */ ([style]));
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue(
      /** @type {any} */ ([
        { name: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js' },
        { name: 'https://example.com/dist/chunks/map.js' },
        { name: 'https://example.com/dist/chunks/assets/shared-a1B2_c3.js' },
        { name: 'https://example.com/admin/assets/gitlab-a1b2.mjs?v=1' },
        { name: 'https://api.github.com/user' },
        { name: 'https://example.com/photo.jpg' },
      ]),
    );

    expect(getLoadedURLs()).toEqual([
      'https://example.com/admin/',
      expect.stringMatching(/^https:\/\/example\.com\/admin\/config\.yml\?_=\d{13}$/),
      'https://example.com/cms.js',
      'https://example.com/preview.css',
      'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
      'https://example.com/dist/chunks/map.js',
      'https://example.com/dist/chunks/assets/shared-a1B2_c3.js',
      'https://example.com/admin/assets/gitlab-a1b2.mjs?v=1',
    ]);
    vi.restoreAllMocks();
  });
});

describe('getServiceWorkerPath()', () => {
  test('leaves out a site with a private configuration file', () => {
    /** @type {any} */
    const config = { backend: { name: 'github' }, service_worker: 'sw.js' };

    expect(getServiceWorkerPath(config)).toBe('sw.js');
    config.backend.private_config = 'config.yml';
    expect(getServiceWorkerPath(config)).toBeUndefined();
    expect(getServiceWorkerPath(undefined)).toBeUndefined();
  });
});

describe('syncServiceWorker()', () => {
  /**
   * Set up the service worker with the given option.
   * @param {string | undefined} path Value of the `service_worker` option.
   * @returns {Promise<void>}
   */
  const sync = (path) =>
    syncServiceWorker(/** @type {any} */ ({ backend: { name: 'github' }, service_worker: path }));

  test('registers the service worker and tells it what to keep', async () => {
    await sync('sw.js');

    expect(serviceWorker.register).toHaveBeenCalledExactlyOnceWith(WORKER_URL, {
      scope: '/admin/',
      updateViaCache: 'none',
    });
    expect(LocalStorage.set).toHaveBeenCalledWith(STORAGE_KEY, WORKER_URL);
    expect(active.postMessage).toHaveBeenCalledWith({
      type: 'precache',
      urls: expect.arrayContaining(['https://example.com/admin/']),
      version: '5.0.0',
    });
  });

  test('keeps the chunks of the settings and the asset tools without the rest waiting for them', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());
    let loadedURLs = [{ name: 'https://example.com/dist/chunks/github.js' }];

    const getEntries = vi
      .spyOn(performance, 'getEntriesByType')
      .mockImplementation(() => /** @type {any} */ (loadedURLs));

    vi.mocked(LocalStorage.get).mockResolvedValue(WORKER_URL);
    vi.mocked(settingsChunk.load).mockReturnValueOnce(promise);
    // The other one is kept even if one of them can’t be loaded
    vi.mocked(imageToolsChunk.load).mockRejectedValueOnce(new Error('Failed to load'));

    const syncing = sync('sw.js');

    await vi.waitFor(() => expect(settingsChunk.load).toHaveBeenCalledOnce());
    expect(assetsChunk.load).toHaveBeenCalledOnce();
    expect(imageToolsChunk.load).toHaveBeenCalledOnce();
    expect(richTextCheckChunk.load).toHaveBeenCalledOnce();
    expect(active.postMessage).toHaveBeenCalledOnce();
    expect(active.postMessage.mock.lastCall[0].urls).toContain(loadedURLs[0].name);

    loadedURLs = [...loadedURLs, { name: 'https://example.com/dist/chunks/settings.js' }];
    resolve({});
    await syncing;
    expect(active.postMessage).toHaveBeenCalledTimes(2);
    expect(active.postMessage.mock.lastCall[0].urls).toContain(loadedURLs[1].name);
    getEntries.mockRestore();
  });

  test('keeps nothing more once the service worker has been unregistered', async () => {
    vi.mocked(LocalStorage.get).mockResolvedValueOnce(WORKER_URL).mockResolvedValueOnce(undefined);
    await sync('sw.js');
    expect(settingsChunk.load).toHaveBeenCalledOnce();
    expect(active.postMessage).toHaveBeenCalledOnce();
  });

  test('leaves the chunks alone when there’s no service worker to register', async () => {
    await sync(undefined);

    expect(settingsChunk.load).not.toHaveBeenCalled();
    expect(assetsChunk.load).not.toHaveBeenCalled();
    expect(imageToolsChunk.load).not.toHaveBeenCalled();
  });

  test.each([
    ['/admin/index.html', 'sw.js', '/admin/sw.js', '/admin/'],
    // The rest of the site is left alone
    ['/admin/', '/sw.js', '/sw.js', '/admin/'],
    ['/admin', '/sw.js', '/sw.js', '/admin'],
    ['/admin', 'sw.js', '/admin/sw.js', '/admin'],
  ])('only controls the admin page at %s with %s', async (pathname, path, scriptPath, scope) => {
    /** @type {any} */ (window).happyDOM.setURL(`https://example.com${pathname}`);
    await sync(path);
    expect(serviceWorker.register).toHaveBeenCalledWith(`https://example.com${scriptPath}`, {
      scope,
      updateViaCache: 'none',
    });
  });

  test('replaces one registered for another script', async () => {
    const unregister = vi.fn();

    vi.mocked(LocalStorage.get).mockResolvedValue('https://example.com/admin/old.js');
    serviceWorker.getRegistrations.mockResolvedValue([
      { active: { scriptURL: 'https://example.com/admin/old.js' }, unregister },
    ]);
    serviceWorker.ready = Promise.resolve({ active: null });

    await sync('sw.js');
    expect(unregister).toHaveBeenCalledOnce();
    expect(serviceWorker.register).toHaveBeenCalledOnce();
  });

  test('keeps the one registered before', async () => {
    vi.mocked(LocalStorage.get).mockResolvedValue(WORKER_URL);
    await sync('sw.js');
    expect(serviceWorker.getRegistrations).not.toHaveBeenCalled();
    expect(serviceWorker.register).toHaveBeenCalledOnce();
  });

  test('removes its service worker once the option is gone, and no other', async () => {
    const unregister = vi.fn();
    const unregisterOther = vi.fn();

    // Nothing has been registered
    await sync(undefined);
    expect(serviceWorker.getRegistrations).not.toHaveBeenCalled();
    // The old service worker may have kept a file since it was unregistered
    expect(caches.delete).toHaveBeenCalledExactlyOnceWith('sveltia-cms-offline');

    vi.mocked(LocalStorage.get).mockResolvedValue(WORKER_URL);
    serviceWorker.getRegistrations.mockResolvedValue([
      { active, unregister },
      { active: { scriptURL: 'https://example.com/sw.js' }, unregister: unregisterOther },
    ]);

    await sync(undefined);
    expect(unregister).toHaveBeenCalledOnce();
    expect(unregisterOther).not.toHaveBeenCalled();
    expect(caches.delete).toHaveBeenCalledTimes(2);
    expect(LocalStorage.delete).toHaveBeenCalledWith(STORAGE_KEY);
  });

  test('carries on when it can’t be registered', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    serviceWorker.register.mockRejectedValue(new DOMException('No', 'SecurityError'));
    await sync('https://other.example/sw.js');
    expect(consoleError).toHaveBeenCalledOnce();

    setContainer(undefined);
    await sync('sw.js');
    expect(consoleError).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});
