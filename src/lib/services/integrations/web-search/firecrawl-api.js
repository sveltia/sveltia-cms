/**
 * Request and response handling of the Firecrawl Search API.
 * @see https://docs.firecrawl.dev/api-reference/endpoint/search
 */

import { isObject } from '@sveltia/utils/object';

import { postJSON } from '$lib/services/integrations/ai/api';
import { firecrawl } from '$lib/services/integrations/web-search/firecrawl';
import { isHttpURL } from '$lib/services/utils/string';

/**
 * @import { ApiErrorCause } from '$lib/services/integrations/ai/api';
 * @import { WebSearchResult } from '$lib/types/private';
 */

const ENDPOINT = 'https://api.firecrawl.dev/v2/search';

/**
 * Maximum length of a query the API accepts.
 */
export const MAX_QUERY_LENGTH = 500;
/**
 * Maximum number of results of a search.
 */
export const MAX_RESULTS = 5;

/**
 * Maximum length of the URL of a result.
 */
const MAX_URL_LENGTH = 2000;
/**
 * Maximum length of the title of a result.
 */
const MAX_TITLE_LENGTH = 200;
/**
 * Maximum length of the description of a result.
 */
const MAX_DESCRIPTION_LENGTH = 500;

/**
 * Messages of the errors with a status that calls for the user’s attention.
 * @type {Record<number, string>}
 */
const ERROR_MESSAGES = {
  401: 'The Firecrawl API key is invalid.',
  402: 'The Firecrawl account is out of credits.',
  429: 'The Firecrawl rate limit has been exceeded. Try again later.',
};

/**
 * Turn a value into a single line of text of a limited length.
 * @param {unknown} value Value, which may not be a string.
 * @param {number} maxLength Maximum length.
 * @returns {string} Text, empty if the value is neither a string nor a number.
 */
const toLine = (value, maxLength) =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).replace(/\s+/g, ' ').trim().slice(0, maxLength)
    : '';

/**
 * Get a result from the response, which is untrusted.
 * @param {unknown} item Item of the response.
 * @returns {WebSearchResult | undefined} Result, or `undefined` if it has no usable URL.
 */
const parseResult = (item) => {
  if (!isObject(item)) {
    return undefined;
  }

  const { url, title, description } = /** @type {Record<string, unknown>} */ (item);

  if (!isHttpURL(url)) {
    return undefined;
  }

  // Normalized, so it holds no spaces or other characters that would break a Markdown link
  const { href } = new URL(/** @type {string} */ (url).trim());

  return href.length > MAX_URL_LENGTH
    ? undefined
    : {
        url: href,
        title: toLine(title, MAX_TITLE_LENGTH),
        description: toLine(description, MAX_DESCRIPTION_LENGTH),
      };
};

/**
 * Search the web with Firecrawl.
 * @param {object} args Arguments.
 * @param {string} args.query Search query. It’s cut short if too long for the API.
 * @param {string} args.apiKey API key.
 * @param {AbortSignal} [args.signal] Signal to cancel the request.
 * @returns {Promise<WebSearchResult[]>} Results.
 * @throws {Error} When the API call fails or returns an invalid response.
 */
export const searchWeb = async ({ query, apiKey, signal }) => {
  /** @type {any} */
  let data;

  try {
    data = await postJSON({
      endpoint: ENDPOINT,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      // No `scrapeOptions`, which would cost more
      body: { query: query.slice(0, MAX_QUERY_LENGTH), limit: MAX_RESULTS },
      apiLabel: firecrawl.apiLabel,
      signal,
    });
  } catch (ex) {
    const { status = 0 } = /** @type {ApiErrorCause} */ (/** @type {Error} */ (ex).cause ?? {});

    if (Object.hasOwn(ERROR_MESSAGES, status)) {
      throw new Error(ERROR_MESSAGES[status], { cause: /** @type {Error} */ (ex).cause });
    }

    throw ex;
  }

  const items = data?.data?.web;

  if (!Array.isArray(items)) {
    throw new Error('Invalid response format from Firecrawl API.');
  }

  return items
    .map(parseResult)
    .filter((result) => !!result)
    .slice(0, MAX_RESULTS);
};
