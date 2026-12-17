import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  respond as _respond,
  precache,
  startWorker,
} from '$lib/services/app/service-worker/worker';

const SCOPE = 'https://example.com/admin/';
const PINNED_URL = 'https://unpkg.com/@sveltia/cms@5.0.0/dist/sveltia-cms.js';
/** @type {Map<string, Response>} */
let store;
/** @type {import('vitest').Mock} */
let fetchMock;
/** @type {any} */
let cache;

beforeEach(() => {
  store = new Map();
  cache = {
    match: vi.fn(async (key) => store.get(key)?.clone()),
    put: vi.fn(async (key, response) => void store.set(key, response)),
    keys: vi.fn(async () => [...store.keys()].map((url) => ({ url }))),
    delete: vi.fn(async ({ url }) => store.delete(url)),
  };
  fetchMock = vi.fn(async () => new Response('fresh'));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('caches', { open: vi.fn(async () => cache) });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Create a request with properties a constructor doesn’t take.
 * @param {string} url URL.
 * @param {Record<string, any>} [props] Properties.
 * @returns {Request} Request.
 */
const createRequest = (url, props = {}) =>
  /** @type {any} */ ({
    url,
    method: 'GET',
    mode: 'cors',
    destination: 'script',
    headers: new Headers(),
    ...props,
  });

/**
 * Answer a request, then wait until the copy of the response has been written.
 * @param {Request} request Request.
 * @returns {Promise<Response>} Response.
 */
const respond = async (request) => {
  /** @type {Promise<void>[]} */
  const promises = [];
  const response = await _respond(request, (promise) => promises.push(promise));

  await Promise.all(promises);

  return response;
};

describe('respond()', () => {
  test('doesn’t hold the file back until it’s been kept', async () => {
    const { promise, resolve } = Promise.withResolvers();
    const waitUntil = vi.fn();

    cache.put.mockReturnValue(promise);

    const response = await _respond(createRequest(`${SCOPE}a.js`), waitUntil);

    expect(await response.text()).toBe('fresh');
    expect(waitUntil).toHaveBeenCalledExactlyOnceWith(expect.any(Promise));
    resolve(undefined);
  });

  test('takes a file that never changes from the cache', async () => {
    expect(await (await respond(createRequest(PINNED_URL))).text()).toBe('fresh');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(await (await respond(createRequest(PINNED_URL))).text()).toBe('fresh');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  test('asks for any other file first, and falls back to the cache', async () => {
    const url = `${SCOPE}config.yml`;

    store.set(url, new Response('old'));
    expect(await (await respond(createRequest(`${url}?_=1797500000000`))).text()).toBe('fresh');

    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await (await respond(createRequest(`${url}?_=1797500000001`))).text()).toBe('fresh');
    await expect(respond(createRequest(`${SCOPE}other.js`))).rejects.toThrow('Failed to fetch');
  });

  test('doesn’t keep an error page', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 503 }));
    expect((await respond(createRequest(`${SCOPE}a.js`))).status).toBe(503);
    expect(store.size).toBe(0);
  });

  test('requests a CDN script openly, so the response isn’t opaque', async () => {
    await respond(createRequest('https://unpkg.com/@sveltia/cms/a.js', { mode: 'no-cors' }));
    expect(fetchMock.mock.calls[0][0]).toMatchObject({ mode: 'cors', credentials: 'omit' });

    // Another host may not allow it
    const request = createRequest('https://cdn.example/a.js', { mode: 'no-cors' });
    /** @type {any} */
    const opaque = { ok: false, type: 'opaque' };

    opaque.clone = vi.fn(() => opaque);

    fetchMock.mockResolvedValue(opaque);
    await respond(request);
    expect(fetchMock).toHaveBeenLastCalledWith(request);
    expect(store.get('https://cdn.example/a.js')).toBe(opaque);
  });

  test('keeps a page that has been redirected in a form the browser accepts', async () => {
    const redirected = new Response('page');

    Object.defineProperty(redirected, 'redirected', { value: true });
    // `clone()` doesn’t copy the property
    vi.spyOn(redirected, 'clone').mockReturnValue(redirected);
    fetchMock.mockResolvedValue(redirected);

    await respond(createRequest(`${SCOPE}?code=abc&state=xyz`, { mode: 'navigate' }));
    expect(store.get(SCOPE)?.redirected).toBe(false);
    expect(await store.get(SCOPE)?.text()).toBe('page');
  });

  test('gives the file even if the cache can’t be read', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(caches.open).mockRejectedValue(new DOMException('No', 'SecurityError'));
    expect(await (await respond(createRequest(PINNED_URL))).text()).toBe('fresh');
    consoleError.mockRestore();
  });

  test('gives the file even if it can’t be kept', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    cache.put.mockRejectedValue(new DOMException('Full', 'QuotaExceededError'));
    expect(await (await respond(createRequest(`${SCOPE}a.js`))).text()).toBe('fresh');
    expect(consoleError).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});

describe('precache()', () => {
  test('keeps the files, and deletes those of another release', async () => {
    const outdatedURL = PINNED_URL.replace('5.0.0', '4.0.0');

    store.set(outdatedURL, new Response('old'));
    store.set(PINNED_URL, new Response('current'));
    fetchMock.mockImplementation(async ({ url }) => {
      if (url.endsWith('missing.js')) {
        throw new TypeError('Failed to fetch');
      }

      return new Response('fresh');
    });

    await precache({
      type: 'precache',
      version: '5.0.0',
      urls: [PINNED_URL, SCOPE, `${SCOPE}missing.js`],
    });

    expect([...store.keys()]).toEqual([PINNED_URL, SCOPE]);
    expect(await store.get(PINNED_URL)?.text()).toBe('current');
    expect(await store.get(SCOPE)?.text()).toBe('fresh');
    // What’s there already isn’t requested again
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('startWorker()', () => {
  test('answers the requests for the parts of the app only', async () => {
    const worker = Object.assign(new EventTarget(), {
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn(async () => undefined) },
      registration: { scope: SCOPE },
    });

    /**
     * Dispatch an event to the worker.
     * @param {string} type Event type.
     * @param {Record<string, any>} [props] Event properties.
     * @returns {any} Event.
     */
    const dispatch = (type, props = {}) => {
      const event = Object.assign(new Event(type), {
        waitUntil: vi.fn(),
        respondWith: vi.fn(),
        ...props,
      });

      worker.dispatchEvent(event);

      return event;
    };

    startWorker(worker);

    dispatch('install');
    expect(worker.skipWaiting).toHaveBeenCalledOnce();
    expect(dispatch('activate').waitUntil).toHaveBeenCalledOnce();
    expect(worker.clients.claim).toHaveBeenCalledOnce();

    const event = dispatch('fetch', { request: createRequest(PINNED_URL) });

    expect(event.respondWith).toHaveBeenCalledOnce();
    await event.respondWith.mock.calls[0][0];
    expect(event.waitUntil).toHaveBeenCalledOnce();
    expect(
      dispatch('fetch', {
        request: createRequest('https://api.github.com/user', { destination: '' }),
      }).respondWith,
    ).not.toHaveBeenCalled();

    const message = { type: 'precache', urls: [], version: '5.0.0' };

    expect(dispatch('message', { data: message }).waitUntil).toHaveBeenCalledOnce();
    expect(dispatch('message', { data: { type: 'other' } }).waitUntil).not.toHaveBeenCalled();
    expect(dispatch('message', { data: null }).waitUntil).not.toHaveBeenCalled();
  });
});
