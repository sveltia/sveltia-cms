// @ts-nocheck
import { sleep } from '@sveltia/utils/misc';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  clearStockCache,
  createStockFetchers,
  fetchJSON,
  fetchPagedResults,
  getSupportedLocale,
} from '$lib/services/integrations/media-libraries/stock/utils';

const mockLocale = vi.hoisted(() => ({ current: 'en-US' }));

vi.mock('@sveltia/i18n', () => ({ locale: mockLocale }));
vi.mock('@sveltia/utils/misc', () => ({ sleep: vi.fn(async () => undefined) }));

beforeEach(() => {
  mockLocale.current = 'en-US';
  vi.stubGlobal('fetch', vi.fn());
  clearStockCache();
});

describe('getSupportedLocale()', () => {
  const locales = ['en-US', 'pt-BR', 'ja-JP'];

  test('returns an exact match regardless of case', () => {
    mockLocale.current = 'pt-br';
    expect(getSupportedLocale(locales, 'en-US')).toBe('pt-BR');
  });

  test('falls back to the same language', () => {
    mockLocale.current = 'pt-PT';
    expect(getSupportedLocale(locales, 'en-US')).toBe('pt-BR');

    mockLocale.current = 'ja';
    expect(getSupportedLocale(locales, 'en-US')).toBe('ja-JP');
  });

  test('prefers a locale of the same language written in the same script', () => {
    const unsplash = ['en', 'zh-Hans', 'zh-Hant', 'sr-Cyrl', 'sr-Latn'];
    const pexels = ['en-US', 'zh-CN', 'zh-TW'];

    ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-HK'].forEach((locale) => {
      mockLocale.current = locale;
      expect(getSupportedLocale(unsplash, 'en')).toBe('zh-Hant');
      expect(getSupportedLocale(pexels, 'en-US')).toBe('zh-TW');
    });

    ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-SG'].forEach((locale) => {
      mockLocale.current = locale;
      expect(getSupportedLocale(unsplash, 'en')).toBe('zh-Hans');
      expect(getSupportedLocale(pexels, 'en-US')).toBe('zh-CN');
    });

    mockLocale.current = 'sr-Latn-RS';
    expect(getSupportedLocale(unsplash, 'en')).toBe('sr-Latn');
  });

  test('falls back to the same language written in another script', () => {
    mockLocale.current = 'zh-TW';
    expect(getSupportedLocale(['en', 'zh'], 'en')).toBe('zh');
  });

  test('falls back to the given locale', () => {
    mockLocale.current = 'fr-FR';
    expect(getSupportedLocale(locales, 'en-US')).toBe('en-US');

    mockLocale.current = 'unsupported-locale';
    expect(getSupportedLocale(locales, 'en-US')).toBe('en-US');
  });

  test('works with language-only codes', () => {
    mockLocale.current = 'de-AT';
    expect(getSupportedLocale(['en', 'de'], 'en')).toBe('de');
  });
});

describe('fetchJSON()', () => {
  test('parses a successful response', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue({ hits: [] }) });

    expect(await fetchJSON('https://example.com/api', { headers: { a: 'b' } })).toEqual({
      hits: [],
    });
    expect(fetch).toHaveBeenCalledWith('https://example.com/api', { headers: { a: 'b' } });
  });

  test('omits the request options when not given', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue({}) });

    await fetchJSON('https://example.com/api');

    expect(fetch).toHaveBeenCalledWith('https://example.com/api');
  });

  test('throws when the request failed', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 401 });

    await expect(fetchJSON('https://example.com/api')).rejects.toThrow(
      'Failed to fetch https://example.com/api: 401',
    );
  });

  test('leaves the query string and fragment out of the error message', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 429 });

    await expect(fetchJSON('https://example.com/api/?key=secret&q=a#top')).rejects.toThrow(
      new Error('Failed to fetch https://example.com/api/: 429'),
    );
  });

  test('uses a generic error message for a URL that can’t be parsed', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 400 });

    await expect(fetchJSON('/api?key=secret')).rejects.toThrow(
      new Error('Failed to fetch the resource: 400'),
    );
  });
});

describe('fetchPagedResults()', () => {
  /**
   * Extract the results from a page.
   * @param {{ items: number[], more: boolean }} response Response.
   * @returns {{ results: number[], hasMore: boolean }} Results and whether another page follows.
   */
  const parsePage = ({ items, more }) => ({ results: items, hasMore: more });

  test('fetches pages until the API reports no more', async () => {
    const fetchPage = vi.fn(async (page) => ({ items: [page], more: page < 2 }));
    const results = await fetchPagedResults({ maxPages: 5, fetchPage, parsePage });

    expect(results).toEqual([1, 2]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(50);
  });

  test('stops at the page limit', async () => {
    const fetchPage = vi.fn(async (page) => ({ items: [page], more: true }));
    const results = await fetchPagedResults({ maxPages: 3, fetchPage, parsePage });

    expect(results).toEqual([1, 2, 3]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  test('passes the page number to the parser', async () => {
    const fetchPage = vi.fn(async () => ({ total: 2 }));
    /**
     * Extract the results from a page, using the page number.
     * @param {{ total: number }} response Response.
     * @param {number} page Page number.
     * @returns {{ results: number[], hasMore: boolean }} Results and whether another page follows.
     */
    const parseNumberedPage = ({ total }, page) => ({ results: [page], hasMore: page < total });

    const results = await fetchPagedResults({
      maxPages: 5,
      fetchPage,
      parsePage: parseNumberedPage,
    });

    expect(results).toEqual([1, 2]);
  });

  test('propagates a failed page', async () => {
    const fetchPage = vi.fn(async () => {
      throw new Error('boom');
    });

    await expect(fetchPagedResults({ maxPages: 2, fetchPage, parsePage })).rejects.toThrow('boom');
  });
});

describe('createStockFetchers() cache', () => {
  const HOUR = 60 * 60 * 1000;
  const options = { apiKey: 'key-1' };
  /**
   * Create a successful response.
   * @param {any} data Response body.
   * @returns {object} Response.
   */
  const ok = (data) => ({ ok: true, json: vi.fn().mockResolvedValue(data) });
  /**
   * Get the query parameters to list pictures.
   * @returns {Record<string, any>} Parameters.
   */
  const getListParams = () => ({ q: 'cat' });
  /**
   * Get the query parameters to search pictures, including the app language.
   * @param {string} query Search query.
   * @returns {Record<string, any>} Parameters.
   */
  const getSearchParams = (query) => ({ q: query, lang: mockLocale.current });
  /**
   * Get the query parameters to search pictures, without the app language.
   * @param {string} query Search query.
   * @returns {Record<string, any>} Parameters.
   */
  const getQueryOnly = (query) => ({ q: query });
  /**
   * Convert the raw results into assets.
   * @param {string[]} results Results.
   * @returns {{ id: string }[]} Assets.
   */
  const parseResults = (results) => results.map((id) => ({ id }));
  /**
   * Convert the raw results into assets holding an object.
   * @param {string[]} results Results.
   * @returns {{ license: { name: string } }[]} Assets.
   */
  const parseNestedResults = (results) => results.map((name) => ({ license: { name } }));

  /**
   * Create the functions of a fake provider.
   * @param {object} [overrides] Arguments to override.
   * @returns {ReturnType<typeof createStockFetchers>} Functions.
   */
  const createFetchers = (overrides = {}) =>
    createStockFetchers({
      listURL: 'https://example.com/api',
      searchURL: 'https://example.com/api',
      getListParams,
      getSearchParams,
      searchKey: 'hits',
      listKey: 'hits',
      parseResults,
      ...overrides,
    });

  /**
   * Check whether another page follows, which is true of the first page only.
   * @param {any} _response Response.
   * @param {number} page Page number.
   * @returns {boolean} Result.
   */
  const secondPageIsLast = (_response, page) => page < 2;
  /**
   * Report that another page always follows.
   * @returns {boolean} Result.
   */
  const alwaysHasMore = () => true;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockImplementation(async () => ok({ hits: ['a'] }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('reuses the results of list and search calls', async () => {
    const { list, search } = createFetchers();

    expect(await list(options)).toEqual([{ id: 'a' }]);
    expect(await list(options)).toEqual([{ id: 'a' }]);
    expect(await search('dog', options)).toEqual([{ id: 'a' }]);
    expect(await search(' dog ', options)).toEqual([{ id: 'a' }]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('keeps list and search apart even with the same request', async () => {
    const { list, search } = createFetchers({ getSearchParams: getQueryOnly });

    await list(options);
    await search('cat', options);

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('keeps queries, API keys, languages, parameters and endpoints apart', async () => {
    const { search } = createFetchers();

    await search('dog', options);
    await search('cat', options);
    await search('dog', { apiKey: 'key-2' });
    mockLocale.current = 'ja';
    await search('dog', options);
    await createFetchers({ searchURL: 'https://example.org/api' }).search('dog', options);

    expect(fetch).toHaveBeenCalledTimes(5);
  });

  test('fetches again once the results have expired', async () => {
    const { list } = createFetchers();

    await list(options);
    vi.advanceTimersByTime(24 * HOUR - 1);
    await list(options);
    expect(fetch).toHaveBeenCalledTimes(1);

    // Reading the results doesn’t extend their lifetime
    vi.advanceTimersByTime(1);
    await list(options);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('counts the lifetime from when the request was made', async () => {
    const { promise, resolve } = Promise.withResolvers();
    const { list } = createFetchers();

    vi.mocked(fetch).mockReturnValueOnce(promise);

    const first = list(options);

    vi.advanceTimersByTime(HOUR);
    resolve(ok({ hits: ['a'] }));
    await first;
    vi.advanceTimersByTime(23 * HOUR);
    await list(options);

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('shares a request in flight', async () => {
    const { list } = createFetchers();
    const [first, second] = await Promise.all([list(options), list(options)]);

    expect(first).toEqual(second);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('doesn’t remember a failed request', async () => {
    const { list } = createFetchers();

    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 500 });

    const results = await Promise.allSettled([list(options), list(options)]);

    expect(results.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(await list(options)).toEqual([{ id: 'a' }]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('doesn’t remember results that can’t be parsed', async () => {
    const { list } = createFetchers();

    vi.mocked(fetch).mockResolvedValueOnce(ok({}));

    await expect(list(options)).rejects.toThrow(TypeError);
    expect(await list(options)).toEqual([{ id: 'a' }]);
  });

  test('keeps a newer entry when an older request fails', async () => {
    const { promise, reject } = Promise.withResolvers();
    const { list } = createFetchers();

    vi.mocked(fetch).mockReturnValueOnce(promise);

    const first = list(options);

    vi.advanceTimersByTime(24 * HOUR);
    await list(options);
    reject(new Error('boom'));
    await expect(first).rejects.toThrow('boom');
    await list(options);

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('drops the least recently used results beyond 50', async () => {
    const { search } = createFetchers();
    const queries = Array.from({ length: 50 }, (_, index) => `query-${index}`);

    await Promise.all(queries.map((query) => search(query, options)));
    // Use the oldest one, so the second oldest is dropped instead
    await search('query-0', options);
    await search('query-50', options);
    expect(fetch).toHaveBeenCalledTimes(51);

    await search('query-0', options);
    expect(fetch).toHaveBeenCalledTimes(51);

    await search('query-1', options);
    expect(fetch).toHaveBeenCalledTimes(52);
  });

  test('protects the cached results from the caller', async () => {
    const { list } = createFetchers();
    const first = await list(options);

    first[0].id = 'changed';
    first.push({ id: 'b' });

    const second = await list(options);

    expect(second).toEqual([{ id: 'a' }]);
    second.length = 0;
    expect(await list(options)).toEqual([{ id: 'a' }]);
  });

  test('protects nested values of the cached results', async () => {
    const { list } = createFetchers({ parseResults: parseNestedResults });
    const [first] = await list(options);

    first.license.name = 'changed';

    expect(await list(options)).toEqual([{ license: { name: 'a' } }]);
  });

  test('parses the whole search response without `searchKey`', async () => {
    const parseWhole = vi.fn(() => []);
    const { search } = createFetchers({ searchKey: undefined, parseResults: parseWhole });

    await search('dog', options);
    expect(parseWhole).toHaveBeenCalledWith({ hits: ['a'] });
  });

  test('caches all the pages of a search as a whole', async () => {
    const { search } = createFetchers({ maxPages: 3, hasMore: secondPageIsLast });

    expect(await search('dog', options)).toEqual([{ id: 'a' }, { id: 'a' }]);
    expect(await search('dog', options)).toEqual([{ id: 'a' }, { id: 'a' }]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('forgets a search when a later page fails', async () => {
    const { search } = createFetchers({ maxPages: 2, hasMore: alwaysHasMore });

    vi.mocked(fetch)
      .mockResolvedValueOnce(ok({ hits: ['a'] }))
      .mockResolvedValueOnce({ ok: false, status: 429 });

    await expect(search('dog', options)).rejects.toThrow('429');
    expect(await search('dog', options)).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  test('doesn’t cache `fetchJSON()`', async () => {
    await fetchJSON('https://example.com/api');
    await fetchJSON('https://example.com/api');

    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
