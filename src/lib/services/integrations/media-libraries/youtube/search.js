import { createRequestSignal } from '$lib/services/integrations/media-libraries/youtube/signal';
import { getOrCreateBounded } from '$lib/services/utils/cache';
import { decodeHTMLEntities } from '$lib/services/utils/html';
import { getLanguageScript } from '$lib/services/utils/locale';
import { formatYouTubeVideo } from '$lib/services/utils/media/video/youtube';

/**
 * A video found by a search.
 * @typedef {object} YouTubeSearchResult
 * @property {string} id Video ID.
 * @property {string} title Title.
 * @property {string} channelTitle Name of the channel.
 * @property {string} publishedAt Publication date in ISO 8601, or an empty string.
 */

/**
 * A page of search results.
 * @typedef {object} YouTubeSearchPage
 * @property {YouTubeSearchResult[]} videos Videos, in the order YouTube returns them.
 * @property {string} [nextPageToken] Token to get the next page with, if there is one.
 */

/**
 * Why a search failed.
 * @typedef {'invalid_key' | 'quota' | 'not_enabled' | 'network' | 'failed'} YouTubeSearchReason
 */

const SEARCH_ENDPOINT = 'https://www.googleapis.com/youtube/v3/search';
/**
 * How long results are kept, in milliseconds. YouTube allows 30 days at most.
 */
const CACHE_DURATION = 24 * 60 * 60 * 1000;
/**
 * Number of result pages kept.
 */
const CACHE_SIZE = 50;

/**
 * Error reasons meaning the daily or short-term quota is used up.
 */
const QUOTA_REASONS = [
  'quotaExceeded',
  'rateLimitExceeded',
  'dailyLimitExceeded',
  'userRateLimitExceeded',
  'RATE_LIMIT_EXCEEDED',
];

/**
 * Error reasons meaning the YouTube Data API isn’t turned on for the key’s project.
 */
const NOT_ENABLED_REASONS = ['accessNotConfigured', 'SERVICE_DISABLED'];

/**
 * Error reasons meaning the key is wrong, expired or restricted from this use.
 */
const INVALID_KEY_REASONS = [
  'keyInvalid',
  'keyExpired',
  'API_KEY_INVALID',
  'API_KEY_HTTP_REFERRER_BLOCKED',
  'API_KEY_SERVICE_BLOCKED',
  'API_KEY_IP_ADDRESS_BLOCKED',
];

/**
 * Result pages, kept in memory only. The API key isn’t part of the cache key.
 * @type {Map<string, { time: number, page: YouTubeSearchPage }>}
 */
const cache = new Map();

/**
 * Error of a search, which carries the reason only, so nothing from the request, like the API key,
 * ends up in a message.
 */
export class YouTubeSearchError extends Error {
  /**
   * Create an error.
   * @param {YouTubeSearchReason} reason Why the search failed.
   */
  constructor(reason) {
    super(`YouTube search failed: ${reason}`);
    this.name = 'YouTubeSearchError';
    this.reason = reason;
  }
}

/**
 * Get the language to rank results for, from a locale code.
 * @param {string} locale Locale code, e.g. `en-US`.
 * @returns {string} ISO 639-1 code, or `zh-Hans`/`zh-Hant` for Chinese.
 */
export const getRelevanceLanguage = (locale) => {
  const [language] = locale.split(/[-_]/);

  if (language === 'zh') {
    // YouTube only has the two scripts, and an invalid code is taken as the Simplified one
    return getLanguageScript(locale.replaceAll('_', '-')) === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans';
  }

  return language;
};

/**
 * Find out why a request has been refused.
 * @param {number} status HTTP status.
 * @param {any} body Response body.
 * @returns {YouTubeSearchReason} Reason.
 */
const getErrorReason = (status, body) => {
  const reasons = [...(body?.error?.errors ?? []), ...(body?.error?.details ?? [])].map(
    (item) => item?.reason,
  );

  /**
   * Check if any of the given reasons has been reported.
   * @param {string[]} list Reasons.
   * @returns {boolean} Result.
   */
  const has = (list) => reasons.some((reason) => list.includes(reason));

  if (status === 429 || has(QUOTA_REASONS)) {
    return 'quota';
  }

  if (has(NOT_ENABLED_REASONS)) {
    return 'not_enabled';
  }

  return status === 401 || has(INVALID_KEY_REASONS) ? 'invalid_key' : 'failed';
};

/**
 * Turn a response into a page of results.
 * @param {any} body Response body.
 * @returns {YouTubeSearchPage} Page.
 */
const parsePage = (body) => {
  const videos = (body.items ?? []).flatMap((/** @type {any} */ item) => {
    const id = item?.id?.videoId;
    const { title, channelTitle, publishedAt } = item?.snippet ?? {};

    // Only a well-formed ID can be formatted
    if (typeof id !== 'string' || !formatYouTubeVideo({ id }, 'id')) {
      return [];
    }

    return [
      {
        id,
        // The API escapes these for HTML, while they’re shown as text
        title: decodeHTMLEntities(String(title ?? '')),
        channelTitle: decodeHTMLEntities(String(channelTitle ?? '')),
        publishedAt: typeof publishedAt === 'string' ? publishedAt : '',
      },
    ];
  });

  const { nextPageToken } = body;

  return typeof nextPageToken === 'string' ? { videos, nextPageToken } : { videos };
};

/**
 * Search YouTube for videos that can be embedded. Each request costs a search from the daily quota
 * of the key’s project, so results are remembered for a day.
 * @param {object} args Arguments.
 * @param {string} args.query Search terms.
 * @param {string} args.apiKey YouTube Data API key.
 * @param {string} args.locale Locale to rank the results for.
 * @param {string} [args.pageToken] Token of the page to get.
 * @param {AbortSignal} [args.signal] Signal to cancel the request.
 * @returns {Promise<YouTubeSearchPage>} Page of results.
 * @throws {YouTubeSearchError} If the search fails.
 */
export const searchYouTubeVideos = async ({ query, apiKey, locale, pageToken, signal }) => {
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    safeSearch: 'strict',
    maxResults: '25',
    q: query,
    relevanceLanguage: getRelevanceLanguage(locale),
    ...(pageToken ? { pageToken } : {}),
  });

  const cacheKey = params.toString();
  const cached = cache.get(cacheKey);

  if (cached) {
    if (Date.now() - cached.time < CACHE_DURATION) {
      return cached.page;
    }

    cache.delete(cacheKey);
  }

  /** @type {Response} */
  let response;
  /** @type {any} */
  let body;

  try {
    response = await fetch(`${SEARCH_ENDPOINT}?${params}`, {
      headers: { 'X-Goog-Api-Key': apiKey },
      credentials: 'omit',
      signal: createRequestSignal(signal),
    });
    body = await response.json().catch(() => undefined);
  } catch {
    throw new YouTubeSearchError('network');
  }

  if (!response.ok) {
    throw new YouTubeSearchError(getErrorReason(response.status, body));
  }

  if (!body) {
    throw new YouTubeSearchError('failed');
  }

  const page = parsePage(body);

  getOrCreateBounded(cache, cacheKey, () => ({ time: Date.now(), page }), CACHE_SIZE);

  return page;
};
