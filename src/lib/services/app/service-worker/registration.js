import { LocalStorage } from '@sveltia/utils/storage';

import { version } from '$lib/services/app';
import { richTextCheckChunk } from '$lib/services/app/rich-text-check';
import { CACHE_NAME, TIMESTAMP_PARAM } from '$lib/services/app/service-worker/constants';
import { isCdnFile } from '$lib/services/app/service-worker/requests';
import { settingsChunk } from '$lib/services/app/settings-loader';
import { assetsChunk } from '$lib/services/assets/assets-loader';
import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';
import { getConfigLinks, getConfigPath } from '$lib/services/config/loader';

/**
 * @import { InternalCmsConfig } from '$lib/types/private';
 * @import { PrecacheMessage } from '$lib/services/app/service-worker/worker';
 */

/**
 * Local storage key of the URL of the service worker the CMS has registered, so it can be told from
 * one the site uses for something else.
 */
export const STORAGE_KEY = 'sveltia-cms.service-worker';

/**
 * Get the path to the site’s service worker script, if the site has turned on offline support with
 * the `service_worker` option. The private configuration file isn’t kept, so a site that has one
 * can’t be started without it.
 * @param {InternalCmsConfig | undefined} config CMS configuration.
 * @returns {string | undefined} Path, relative to the admin page.
 */
export const getServiceWorkerPath = (config) =>
  /** @type {any} */ (config?.backend)?.private_config ? undefined : config?.service_worker;

/**
 * Get the URLs of the files the CMS has loaded so far and needs to start again.
 * @returns {string[]} Absolute URLs.
 */
export const getLoadedURLs = () => {
  const pageURL = new URL(window.location.href);

  // The search parameters are those of a sign-in, if any
  pageURL.hash = '';
  pageURL.search = '';

  return [
    ...new Set([
      pageURL.href,
      ...getConfigLinks().map(({ href }) => {
        const url = new URL(href, pageURL);

        // As the CMS requests the file, so it’s not an outdated copy from the HTTP cache
        url.searchParams.set(TIMESTAMP_PARAM, Date.now().toString());

        return url.href;
      }),
      ...[...document.scripts].map(({ src }) => src).filter(Boolean),
      ...[...document.querySelectorAll('link[rel="stylesheet"]')].map(
        (link) => /** @type {HTMLLinkElement} */ (link).href,
      ),
      ...performance
        .getEntriesByType('resource')
        .map(({ name }) => name)
        // The parts of the app are told by their extension, as they can be anywhere on a site that
        // bundles the npm package, while a CDN also serves them without one
        .filter((url) => {
          const parsedURL = new URL(url);

          return isCdnFile(parsedURL) || /\.(?:m?js|css|woff2?)$/.test(parsedURL.pathname);
        }),
    ]),
  ];
};

/**
 * Unregister the service worker the CMS has registered earlier, if any, and delete its cache. This
 * is how a site turns offline support off again.
 * @returns {Promise<void>}
 */
const unregister = async () => {
  const registeredURL = await LocalStorage.get(STORAGE_KEY);

  // Even if nothing is registered any more: an unregistered service worker stays in control of the
  // page until it’s closed, and may have kept another file since the cache was deleted
  await caches.delete(CACHE_NAME);

  if (!registeredURL) {
    return;
  }

  const registrations = await navigator.serviceWorker.getRegistrations();

  await Promise.all(
    registrations
      .filter(({ active, waiting, installing }) =>
        [active, waiting, installing].some((worker) => worker?.scriptURL === registeredURL),
      )
      .map((registration) => registration.unregister()),
  );

  await LocalStorage.delete(STORAGE_KEY);
};

/**
 * Register the service worker given with the `service_worker` option, and have it keep the files
 * the CMS has loaded.
 * @param {string} path Path to the script, relative to the admin page.
 * @returns {Promise<void>}
 */
const register = async (path) => {
  const { origin, pathname } = window.location;
  // The folder the configuration file is in as well, e.g. `/admin/` for `/admin/index.html`
  const dir = getConfigPath(pathname).replace(/[^/]+$/, '');
  const url = new URL(path, `${origin}${dir}`).href;

  // Another script takes the place of the one registered earlier
  if ((await LocalStorage.get(STORAGE_KEY)) !== url) {
    await unregister();
  }

  await navigator.serviceWorker.register(url, {
    // Only the admin page, so the rest of the site is left alone wherever the script is. A browser
    // refuses a script in `/admin/` for a page served as `/admin`, which takes one at the root
    scope: pathname.startsWith(dir) ? dir : pathname,
    // The script imported from the CDN is checked for an update as well, not only the site’s own
    updateViaCache: 'none',
  });
  await LocalStorage.set(STORAGE_KEY, url);

  const { active } = await navigator.serviceWorker.ready;

  /**
   * Have the service worker keep the files loaded so far.
   */
  const precache = () => {
    active?.postMessage(
      /** @type {PrecacheMessage} */ ({ type: 'precache', urls: getLoadedURLs(), version }),
    );
  };

  precache();

  // The settings, the asset tools, the image tools and the rich text editor work offline, but their
  // chunks are only fetched once the user opens them, so load them now to have them kept as well.
  // That can take a while, so the files above don’t wait for them
  await Promise.allSettled([
    settingsChunk.load(),
    assetsChunk.load(),
    imageToolsChunk.load(),
    richTextCheckChunk.load(),
  ]);

  // The service worker may have been unregistered in the meantime, and its cache deleted
  if ((await LocalStorage.get(STORAGE_KEY)) === url) {
    precache();
  }
};

/**
 * Register or unregister the service worker according to the `service_worker` option. It only makes
 * the CMS available offline, so a failure is logged rather than shown to the user.
 * @param {InternalCmsConfig | undefined} config CMS configuration, or `undefined` to unregister it.
 * @returns {Promise<void>}
 */
export const syncServiceWorker = async (config) => {
  if (!navigator.serviceWorker) {
    return;
  }

  const path = getServiceWorkerPath(config);

  try {
    await (path ? register(path) : unregister());
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to set up the service worker.', ex);
  }
};
