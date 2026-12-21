import { CACHE_NAME } from '$lib/services/app/service-worker/constants';
import {
  getCacheKey,
  isCacheableRequest,
  isCdnFile,
  isImmutable,
  isOutdated,
} from '$lib/services/app/service-worker/requests';

/**
 * Message the CMS sends the service worker once it has started, with what it has loaded.
 * @typedef {object} PrecacheMessage
 * @property {'precache'} type Message type.
 * @property {string[]} urls URLs of the files the CMS needs to start: the admin page, the
 * configuration files, and the scripts, styles and fonts. They were loaded before the service
 * worker took control on the first visit, so it hasn’t seen them.
 * @property {string} version Version of the CMS.
 */

/**
 * Keep the response of a request for when the user is offline. An error page isn’t kept, as it
 * would take the place of a working file.
 * @param {Request} request Request.
 * @param {Response} response Copy of the response.
 * @returns {Promise<void>}
 */
const keep = async (request, response) => {
  if (!response.ok && response.type !== 'opaque') {
    return;
  }

  try {
    const cache = await caches.open(CACHE_NAME);

    await cache.put(
      getCacheKey(request),
      // Without the original’s properties for a page: its URL can hold a one-time code after a
      // sign-in, and a browser refuses one that has followed a redirect
      request.mode === 'navigate'
        ? new Response(response.body, { status: response.status, headers: response.headers })
        : response,
    );
  } catch (ex) {
    // The file still works, e.g. when the storage quota is exceeded
    // eslint-disable-next-line no-console
    console.error('Failed to cache a file for offline use.', ex);
  }
};

/**
 * Fetch a file.
 * @param {Request} request Request.
 * @returns {Promise<Response>} Response.
 */
const fetchFile = (request) =>
  // A script loaded with a `<script>` tag without the `crossorigin` attribute gets an opaque
  // response, which can’t be told from an error, and takes up several megabytes of the storage
  // quota in Chrome whatever its size. The CDNs allow any origin, so the file is requested openly
  fetch(
    request.mode === 'no-cors' && isCdnFile(new URL(request.url))
      ? new Request(request.url, { mode: 'cors', credentials: 'omit' })
      : request,
  );

/**
 * Get a file. One that never changes comes from the cache if it’s there. Anything else is requested
 * first, so a new release or configuration is picked up right away, and only comes from the cache
 * when the request gets no answer. The page gets the file as it arrives, while a copy is kept.
 * @param {Request} request Request.
 * @param {(promise: Promise<void>) => void} waitUntil Function that keeps the service worker
 * running until the copy has been written.
 * @returns {Promise<Response>} Response.
 * @throws {TypeError} When the request gets no answer, and the file isn’t in the cache.
 */
export const respond = async (request, waitUntil) => {
  /**
   * Find the file in the cache. If the cache can’t be read, e.g. with the storage turned off, the
   * file still has to be loaded, so it’s taken for an empty one.
   * @returns {Promise<Response | undefined>} Response, if any.
   */
  const findCached = async () => {
    try {
      return await (await caches.open(CACHE_NAME)).match(getCacheKey(request));
    } catch {
      return undefined;
    }
  };

  if (isImmutable(request.url)) {
    const cached = await findCached();

    if (cached) {
      return cached;
    }
  }

  try {
    const response = await fetchFile(request);

    waitUntil(keep(request, response.clone()));

    return response;
  } catch (ex) {
    const cached = await findCached();

    if (cached) {
      return cached;
    }

    throw ex;
  }
};

/**
 * Keep the files the CMS has loaded before the service worker took control, and delete those of
 * another release.
 * @param {PrecacheMessage} message Message.
 * @returns {Promise<void>}
 */
export const precache = async ({ urls, version }) => {
  const cache = await caches.open(CACHE_NAME);
  const requests = await cache.keys();

  await Promise.all([
    ...requests
      .filter(({ url }) => isOutdated(url, version))
      .map((request) => cache.delete(request)),
    ...urls.map(async (url) => {
      const request = new Request(url);

      // Once it’s in control, the service worker keeps the latest version of a file by itself
      if (await cache.match(getCacheKey(request))) {
        return;
      }

      try {
        await keep(request, await fetchFile(request));
      } catch {
        // Kept the next time the file is loaded
      }
    }),
  ]);
};

/**
 * Start the service worker: take control of the admin page right away, rather than once every tab
 * has been closed, and answer its requests.
 * @param {any} worker `ServiceWorkerGlobalScope`.
 */
export const startWorker = (worker) => {
  worker.addEventListener('install', () => {
    worker.skipWaiting();
  });

  worker.addEventListener('activate', (/** @type {any} */ event) => {
    event.waitUntil(worker.clients.claim());
  });

  worker.addEventListener('fetch', (/** @type {any} */ event) => {
    if (isCacheableRequest(event.request, worker.registration.scope)) {
      event.respondWith(respond(event.request, (promise) => event.waitUntil(promise)));
    }
  });

  worker.addEventListener('message', (/** @type {any} */ event) => {
    if (event.data?.type === 'precache') {
      event.waitUntil(precache(event.data));
    }
  });
};
