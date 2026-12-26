import { locale as appLocale } from '@sveltia/i18n';

import { getOrCreateBounded } from '$lib/services/utils/cache';
import { getLanguageScript } from '$lib/services/utils/locale';
import { fetchPages } from '$lib/services/utils/paging';

/**
 * @import { ExternalAsset, MediaLibraryFetchOptions } from '$lib/types/private';
 */

/**
 * How long a result is cached, counted from when it was requested. Pixabay’s API terms require
 * requests to be cached for 24 hours, and the request limits of other APIs are low.
 */
const CACHE_LIFETIME = 24 * 60 * 60 * 1000;
/**
 * Maximum number of results to cache. The least recently used one is dropped beyond that.
 */
const CACHE_SIZE = 50;
/**
 * Results of the `list` and `search` calls, including those in flight. They’re only kept in memory,
 * and the keys, which hold API keys, must never be logged or stored.
 * @type {Map<string, { expiresAt: number, promise: Promise<ExternalAsset[]> }>}
 */
const resultCache = new Map();

/**
 * Forget all the cached results. Only meant for tests, which repeat requests with different
 * responses; reloading the page is what clears the cache in the app.
 */
export const clearStockCache = () => {
  resultCache.clear();
};

/**
 * Get the results of a request from the cache, or send the request and cache its results. Calls
 * made while the request is in flight share it, and a failed request isn’t remembered.
 * @param {string} key Cache key, identifying everything the results depend on.
 * @param {() => Promise<ExternalAsset[]>} fetchResults Function to send the request.
 * @returns {Promise<ExternalAsset[]>} Copy of the results, so the caller can’t change the cache.
 */
const getCachedResults = async (key, fetchResults) => {
  if (Date.now() >= (resultCache.get(key)?.expiresAt ?? Infinity)) {
    resultCache.delete(key);
  }

  const { promise } = getOrCreateBounded(
    resultCache,
    key,
    () => {
      const entry = {
        expiresAt: Date.now() + CACHE_LIFETIME,
        promise: fetchResults().catch((ex) => {
          // The entry may have been replaced in the meantime, after expiring or being evicted
          if (resultCache.get(key) === entry) {
            resultCache.delete(key);
          }

          throw ex;
        }),
      };

      return entry;
    },
    CACHE_SIZE,
  );

  return structuredClone(await promise);
};

/**
 * Get the best matching locale supported by a stock asset API: the app locale if the API supports
 * it, otherwise the first supported locale of the same language written in the same script, so
 * Traditional Chinese doesn’t get Simplified Chinese results, otherwise the first supported locale
 * of the same language, otherwise the fallback.
 * @param {string[]} supportedLocales Locale codes supported by the API, either language codes like
 * `en` or language-region codes like `en-US`.
 * @param {string} fallback Locale code to fall back to.
 * @returns {string} Locale code.
 */
export const getSupportedLocale = (supportedLocales, fallback) => {
  const locale = appLocale.current.toLowerCase();
  const [lang] = locale.split('-');
  const languageScript = getLanguageScript(locale);

  return (
    supportedLocales.find((code) => code.toLowerCase() === locale) ??
    (languageScript
      ? supportedLocales.find((code) => getLanguageScript(code) === languageScript)
      : undefined) ??
    supportedLocales.find((code) => code.split('-')[0] === lang) ??
    fallback
  );
};

/**
 * Send a request to a stock asset API and parse the JSON response.
 * @param {string} url Request URL.
 * @param {RequestInit} [init] Request options.
 * @returns {Promise<any>} Parsed response.
 * @throws {Error} When the request failed.
 */
export const fetchJSON = async (url, init) => {
  const response = init ? await fetch(url, init) : await fetch(url);

  if (!response.ok) {
    // The error gets logged, and the query string can hold the API key, as Pixabay requires
    const { origin, pathname } = URL.parse(url) ?? {};
    const target = origin ? `${origin}${pathname}` : 'the resource';

    throw new Error(`Failed to fetch ${target}: ${response.status}`);
  }

  return response.json();
};

/**
 * Create the `list` and `search` functions of a stock asset provider whose API lists curated
 * pictures at one endpoint and searches pictures at another.
 * @param {object} args Arguments.
 * @param {string} args.listURL Endpoint to list curated pictures.
 * @param {string} args.searchURL Endpoint to search pictures.
 * @param {(apiKey: string) => Record<string, string>} [args.getHeaders] Function to get the
 * request headers for the given API key. Default: no headers.
 * @param {(apiKey: string) => Record<string, any>} args.getListParams Function to get the query
 * parameters to list pictures.
 * @param {(query: string, apiKey: string) => Record<string, any>} args.getSearchParams Function
 * to get the query parameters to search pictures.
 * @param {string} [args.resultsKey] Property of a response holding the results. Default: the
 * response itself.
 * @param {(response: any) => boolean} [args.hasMore] Function to check whether another search
 * result page follows, for an API that pages the search results with the `page` query parameter.
 * Default: the results are fetched in a single request without the parameter.
 * @param {number} [args.maxPages] Maximum number of search result pages to fetch. Required with
 * `hasMore`.
 * @param {(results: any) => ExternalAsset[]} args.parseResults Function to convert the results, or
 * the whole response if it’s used as is, into the `ExternalAsset` format.
 * @returns {{
 * list: (options: MediaLibraryFetchOptions) => Promise<ExternalAsset[]>,
 * search: (query: string, options: MediaLibraryFetchOptions) => Promise<ExternalAsset[]>,
 * }} Functions.
 */
export const createStockFetchers = ({
  listURL,
  searchURL,
  getHeaders,
  getListParams,
  getSearchParams,
  resultsKey,
  maxPages,
  hasMore,
  parseResults,
}) => {
  /**
   * Send a request to the API.
   * @param {string} url Endpoint.
   * @param {URLSearchParams} params Query parameters.
   * @param {string} apiKey API key.
   * @returns {Promise<any>} Parsed response.
   */
  const request = (url, params, apiKey) =>
    fetchJSON(`${url}?${params}`, getHeaders && { headers: getHeaders(apiKey) });

  /**
   * Get the results from a response.
   * @param {any} response Response.
   * @returns {any} Results, or the whole response if it’s used as is.
   */
  const getResults = (response) => (resultsKey ? response[resultsKey] : response);

  /**
   * Search pictures, fetching all the pages of the results if the API is paged.
   * @param {URLSearchParams} params Query parameters.
   * @param {string} apiKey API key.
   * @returns {Promise<ExternalAsset[]>} Assets.
   */
  const fetchSearchResults = async (params, apiKey) => {
    if (!hasMore) {
      return parseResults(getResults(await request(searchURL, params, apiKey)));
    }

    const results = await fetchPages(
      async (/** @type {number | undefined} */ page = 1) => {
        params.set('page', String(page));

        const response = await request(searchURL, params, apiKey);

        return { results: getResults(response), next: hasMore(response) ? page + 1 : undefined };
      },
      { maxPages: /** @type {number} */ (maxPages) },
    );

    return parseResults(results);
  };

  return {
    /**
     * Fetch curated pictures. The results are cached.
     * @param {MediaLibraryFetchOptions} options Options.
     * @returns {Promise<ExternalAsset[]>} Assets.
     */
    list: async ({ apiKey }) => {
      const params = new URLSearchParams(getListParams(apiKey));
      const key = JSON.stringify(['list', listURL, String(params), apiKey]);

      return getCachedResults(key, async () =>
        parseResults(getResults(await request(listURL, params, apiKey))),
      );
    },
    /**
     * Search images. The results are cached.
     * @param {string} query Search query.
     * @param {MediaLibraryFetchOptions} options Options.
     * @returns {Promise<ExternalAsset[]>} Assets.
     */
    search: async (query, { apiKey }) => {
      const params = new URLSearchParams(getSearchParams(query.trim(), apiKey));
      // Made before the request, which adds the page number to the parameters
      const key = JSON.stringify(['search', searchURL, String(params), apiKey]);

      return getCachedResults(key, () => fetchSearchResults(params, apiKey));
    },
  };
};

/**
 * Combine the functions of a provider’s photo and video APIs: videos are listed or searched when
 * the `kind` option is `video`, and photos otherwise. The cache keys of the two never collide, as
 * they hold the endpoint and the parameters.
 * @param {object} args Arguments.
 * @param {ReturnType<typeof createStockFetchers>} args.photos Functions for photos.
 * @param {ReturnType<typeof createStockFetchers>} args.videos Functions for videos.
 * @returns {ReturnType<typeof createStockFetchers>} Functions.
 */
export const combineStockFetchers = ({ photos, videos }) => ({
  /**
   * Fetch curated photos or videos.
   * @param {MediaLibraryFetchOptions} options Options.
   * @returns {Promise<ExternalAsset[]>} Assets.
   */
  list: (options) => (options.kind === 'video' ? videos : photos).list(options),
  /**
   * Search photos or videos.
   * @param {string} query Search query.
   * @param {MediaLibraryFetchOptions} options Options.
   * @returns {Promise<ExternalAsset[]>} Assets.
   */
  search: (query, options) => (options.kind === 'video' ? videos : photos).search(query, options),
});
