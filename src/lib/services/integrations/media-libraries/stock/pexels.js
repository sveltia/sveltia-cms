import { createLinkedCredit } from '$lib/services/integrations/media-libraries/stock/credit';
import {
  combineStockFetchers,
  createStockFetchers,
  getSupportedLocale,
} from '$lib/services/integrations/media-libraries/stock/utils';
import {
  createStockVideo,
  getRendition,
} from '$lib/services/integrations/media-libraries/stock/video';

/**
 * @import { ExternalAsset, MediaLibraryService } from '$lib/types/private';
 */

/**
 * @typedef {object} FetchResult
 * @property {number} id Asset ID.
 * @property {string} url Page URL.
 * @property {string} alt Description.
 * @property {{ large2x: string, medium: string }} src Image URLs.
 * @property {string} photographer Photographer name.
 */

/**
 * @typedef {object} VideoFetchResult
 * @property {number} [id] Asset ID.
 * @property {string} [url] Page URL.
 * @property {string} [image] Poster image URL.
 * @property {number} [duration] Duration in seconds.
 * @property {{ name?: string }} [user] Videographer.
 * @property {{ quality?: string, file_type?: string, width?: number, height?: number, size?:
 * number, link?: string }[]} [video_files] Files.
 */

/**
 * @see https://www.pexels.com/api/documentation/#photos-search__parameters__locale
 */
const SUPPORTED_LOCALES = [
  'en-US,pt-BR,es-ES,ca-ES,de-DE,it-IT,fr-FR,sv-SE,id-ID,pl-PL,ja-JP,zh-TW,zh-CN,ko-KR,th-TH,nl-NL',
  'hu-HU,vi-VN,cs-CZ,da-DK,fi-FI,uk-UA,el-GR,ro-RO,nb-NO,sk-SK,tr-TR,ru-RU',
]
  .join(',')
  .split(',');

const ENDPOINT = 'https://api.pexels.com/v1';
const VIDEO_ENDPOINT = `${ENDPOINT}/videos`;

/** @type {Record<string, any>} */
const SEARCH_PARAMS = {
  per_page: 80,
};

const DESCRIPTION_REGEX = /\/photo\/(?<alt>.+?)-\d+\/$/;
const VIDEO_DESCRIPTION_REGEX = /\/video\/(?<alt>.+?)-\d+\/$/;

/**
 * Get the best matching locale supported by Pexels API.
 * @returns {string} Locale code.
 */
export const getLocale = () => getSupportedLocale(SUPPORTED_LOCALES, 'en-US');

/**
 * Parse API results into ExternalAsset format.
 * @param {FetchResult[]} results API results.
 * @returns {ExternalAsset[]} Assets.
 */
export const parseResults = (results) =>
  results.map(({ id, url, alt, src: { large2x, medium }, photographer }) => ({
    id: String(id),
    description: url.match(DESCRIPTION_REGEX)?.groups?.alt.replace(/-/g, ' ') ?? alt,
    previewURL: medium,
    downloadURL: large2x,
    fileName: `pexels-${photographer.split(/\s+/).join('-').toLowerCase()}-${id}.jpg`,
    kind: 'image',
    credit: createLinkedCredit({ name: photographer, serviceLabel: 'Pexels', url }),
    pageURL: url,
  }));

/**
 * Parse video API results into ExternalAsset format. A video without a usable file is left out.
 * @param {VideoFetchResult[]} results API results.
 * @returns {ExternalAsset[]} Assets.
 */
export const parseVideoResults = (results) =>
  results.flatMap(({ id, url, image, duration, user, video_files: files }) => {
    const renditions = (files ?? []).flatMap((file) =>
      file.quality === 'hls' || file.file_type !== 'video/mp4'
        ? []
        : getRendition({
            url: file.link,
            width: file.width,
            height: file.height,
            size: file.size,
          }),
    );

    const name = user?.name?.trim() || 'an unknown author';

    return createStockVideo({
      id,
      description: url?.match(VIDEO_DESCRIPTION_REGEX)?.groups?.alt.replace(/-/g, ' '),
      posterURL: image,
      pageURL: url,
      duration,
      renditions,
      fileName: `pexels-${name.split(/\s+/).join('-').toLowerCase()}-${id}`,
      /**
       * Create the credit.
       * @param {string} pageURL Page URL.
       * @returns {string} Credit HTML.
       */
      credit: (pageURL) =>
        createLinkedCredit({ name, serviceLabel: 'Pexels', url: pageURL, medium: 'Video' }),
    });
  });

/**
 * Get the request headers.
 * @param {string} apiKey API key.
 * @returns {Record<string, string>} Headers.
 */
const getHeaders = (apiKey) => ({ Authorization: apiKey });
/**
 * Check whether another page of search results follows.
 * @param {{ next_page?: string }} response Response.
 * @returns {boolean} Result.
 */
const hasMore = ({ next_page: nextPage }) => !!nextPage;

const photos = createStockFetchers({
  listURL: `${ENDPOINT}/curated`,
  searchURL: `${ENDPOINT}/search`,
  getHeaders,
  /**
   * Get the query parameters to list curated pictures.
   * @returns {Record<string, any>} Parameters.
   */
  getListParams: () => SEARCH_PARAMS,
  /**
   * Get the query parameters to search images.
   * @param {string} query Search query.
   * @returns {Record<string, any>} Parameters.
   */
  getSearchParams: (query) => ({ ...SEARCH_PARAMS, query, locale: getLocale() }),
  resultsKey: 'photos',
  maxPages: 2,
  hasMore,
  parseResults,
});

const videos = createStockFetchers({
  // The API can’t filter out adult content, and the popular videos include nudity, so list the
  // search results for a neutral term instead
  listURL: `${VIDEO_ENDPOINT}/search`,
  searchURL: `${VIDEO_ENDPOINT}/search`,
  getHeaders,
  /**
   * Get the query parameters to list videos. The search term is in English, the default locale.
   * @returns {Record<string, any>} Parameters.
   */
  getListParams: () => ({ ...SEARCH_PARAMS, query: 'nature' }),
  /**
   * Get the query parameters to search videos.
   * @param {string} query Search query.
   * @returns {Record<string, any>} Parameters.
   */
  getSearchParams: (query) => ({ ...SEARCH_PARAMS, query, locale: getLocale() }),
  resultsKey: 'videos',
  maxPages: 2,
  hasMore,
  parseResults: parseVideoResults,
});

/**
 * Fetch curated photos or nature videos, or search either of them.
 * @see https://www.pexels.com/api/documentation/
 */
export const { list, search } = combineStockFetchers({ photos, videos });

/**
 * @type {MediaLibraryService}
 */
export default {
  serviceType: 'stock_assets',
  serviceId: 'pexels',
  serviceLabel: 'Pexels',
  serviceURL: 'https://www.pexels.com/',
  license: { name: 'Pexels License', url: 'https://www.pexels.com/license/' },
  showServiceLink: true,
  hotlinking: false,
  kinds: ['image', 'video'],
  authType: 'api_key',
  developerURL: 'https://www.pexels.com/api/',
  apiKeyURL: 'https://www.pexels.com/api/new/',
  apiKeyPattern: /^[a-zA-Z\d]{56}$/,
  list,
  search,
};
