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
import { getBaseName } from '$lib/services/utils/file';

/**
 * @import { ExternalAsset, MediaLibraryService } from '$lib/types/private';
 */

/**
 * @typedef {object} FetchResult
 * @property {number} id Asset ID.
 * @property {string} webformatURL Image URL.
 * @property {string} previewURL Preview URL.
 * @property {string} largeImageURL Large image URL.
 * @property {number} imageWidth Image width.
 * @property {number} imageHeight Image height.
 * @property {string} pageURL Page URL.
 * @property {string} tags Tags.
 * @property {string} user User name.
 */

/**
 * @typedef {object} VideoFile
 * @property {string} [url] File URL, empty if the size isn’t offered.
 * @property {number} [width] Width.
 * @property {number} [height] Height.
 * @property {number} [size] File size in bytes.
 * @property {string} [thumbnail] Poster image URL.
 */

/**
 * @typedef {object} VideoFetchResult
 * @property {number} [id] Asset ID.
 * @property {string} [pageURL] Page URL.
 * @property {string} [tags] Tags.
 * @property {number} [duration] Duration in seconds.
 * @property {string} [user] User name.
 * @property {{ large?: VideoFile, medium?: VideoFile, small?: VideoFile, tiny?: VideoFile }}
 * [videos] Files.
 */

/**
 * @see https://pixabay.com/api/docs/#api_search_images
 */
const SUPPORTED_LOCALES =
  'cs,da,de,en,es,fr,id,it,hu,nl,no,pl,pt,ro,sk,fi,sv,tr,vi,th,bg,ru,el,ja,ko,zh'.split(',');

const ENDPOINT = 'https://pixabay.com/api';

/** @type {Record<string, any>} */
const SEARCH_PARAMS = {
  image_type: 'photo',
  min_width: 1280,
  safesearch: true,
  per_page: 150,
};

/**
 * Parse API results into ExternalAsset format.
 * @param {FetchResult[]} results API results.
 * @returns {ExternalAsset[]} Assets.
 */
export const parseResults = (results) =>
  results.map(
    ({
      id,
      webformatURL,
      previewURL,
      largeImageURL,
      imageWidth,
      imageHeight,
      pageURL,
      tags,
      user,
    }) => ({
      id: String(id),
      description: tags,
      previewURL: webformatURL.replace('_640.', imageWidth > imageHeight ? '_180.' : '_340.'),
      downloadURL: largeImageURL,
      fileName: getBaseName(previewURL).replace('_150.', '_1280.'),
      kind: 'image',
      credit: createLinkedCredit({ name: user, serviceLabel: 'Pixabay', url: pageURL }),
      pageURL,
    }),
  );

/**
 * Parse video API results into ExternalAsset format. A video without a usable file is left out.
 * @param {VideoFetchResult[]} results API results.
 * @returns {ExternalAsset[]} Assets.
 */
export const parseVideoResults = (results) =>
  results.flatMap(({ id, pageURL, tags, duration, user, videos = {} }) => {
    const { large, medium, small, tiny } = videos;

    // The large file may come with an empty URL and a size of 0
    const renditions = [large, medium, small, tiny].flatMap((file) =>
      file ? getRendition(file) : [],
    );

    const name = user?.trim() || 'an unknown author';

    return createStockVideo({
      id,
      description: tags,
      // The smallest image that’s still sharp enough for the grid
      posterURL: [tiny, small, medium, large].find((file) => file?.thumbnail)?.thumbnail,
      pageURL,
      duration,
      renditions,
      fileName: `pixabay-${id}`,
      /**
       * Create the credit.
       * @param {string} url Page URL.
       * @returns {string} Credit HTML.
       */
      credit: (url) => createLinkedCredit({ name, serviceLabel: 'Pixabay', url, medium: 'Video' }),
    });
  });

/**
 * Get the best matching locale supported by Pixabay API.
 * @returns {string} Locale code.
 */
export const getLocale = () => getSupportedLocale(SUPPORTED_LOCALES, 'en');

const photos = createStockFetchers({
  listURL: `${ENDPOINT}/`,
  searchURL: `${ENDPOINT}/`,
  /**
   * Get the query parameters to list editors’ choice pictures.
   * @param {string} apiKey API key.
   * @returns {Record<string, any>} Parameters.
   */
  getListParams: (apiKey) => ({
    ...SEARCH_PARAMS,
    key: apiKey,
    lang: getLocale(),
    editors_choice: String(true),
  }),
  /**
   * Get the query parameters to search images.
   * @param {string} query Search query.
   * @param {string} apiKey API key.
   * @returns {Record<string, any>} Parameters.
   */
  getSearchParams: (query, apiKey) => ({
    ...SEARCH_PARAMS,
    key: apiKey,
    lang: getLocale(),
    q: query,
  }),
  resultsKey: 'hits',
  parseResults,
});

/** @type {Record<string, any>} */
const VIDEO_PARAMS = {
  safesearch: true,
  per_page: 150,
};

const videos = createStockFetchers({
  listURL: `${ENDPOINT}/videos/`,
  searchURL: `${ENDPOINT}/videos/`,
  /**
   * Get the query parameters to list editors’ choice videos.
   * @param {string} apiKey API key.
   * @returns {Record<string, any>} Parameters.
   */
  getListParams: (apiKey) => ({
    ...VIDEO_PARAMS,
    key: apiKey,
    lang: getLocale(),
    editors_choice: String(true),
  }),
  /**
   * Get the query parameters to search videos.
   * @param {string} query Search query.
   * @param {string} apiKey API key.
   * @returns {Record<string, any>} Parameters.
   */
  getSearchParams: (query, apiKey) => ({
    ...VIDEO_PARAMS,
    key: apiKey,
    lang: getLocale(),
    q: query,
  }),
  resultsKey: 'hits',
  parseResults: parseVideoResults,
});

/**
 * Fetch editors’ choice photos or videos, or search them.
 * @see https://pixabay.com/api/docs/
 */
export const { list, search } = combineStockFetchers({ photos, videos });

/**
 * @type {MediaLibraryService}
 */
export default {
  serviceType: 'stock_assets',
  serviceId: 'pixabay',
  serviceLabel: 'Pixabay',
  serviceURL: 'https://pixabay.com/',
  license: { name: 'Pixabay Content License', url: 'https://pixabay.com/service/license-summary/' },
  showServiceLink: true,
  hotlinking: false,
  kinds: ['image', 'video'],
  authType: 'api_key',
  developerURL: 'https://pixabay.com/service/about/api/',
  apiKeyURL: 'https://pixabay.com/api/docs/#api_key',
  apiKeyPattern: /^\d+-[a-f\d]{25}$/,
  list,
  search,
};
