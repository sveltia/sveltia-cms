// cspell:words oembed

import { sleep } from '@sveltia/utils/misc';

import { getMediaLibraryOptions } from '$lib/services/integrations/media-libraries';
import { createRequestSignal } from '$lib/services/integrations/media-libraries/youtube/signal';
import {
  formatYouTubeVideo,
  getYouTubeThumbnailURL,
} from '$lib/services/utils/media/video/youtube';

/**
 * @import { MediaField, YouTubeOutputFormat } from '$lib/types/public';
 */

/**
 * Formats the `format` option accepts.
 * @type {YouTubeOutputFormat[]}
 */
const OUTPUT_FORMATS = ['url', 'embed_url', 'id', 'embed_code'];
const OEMBED_ENDPOINT = 'https://www.youtube.com/oembed';
/**
 * Statuses the oEmbed endpoint returns for a video that doesn’t exist, is private or can’t be
 * embedded.
 */
const UNAVAILABLE_STATUSES = [400, 401, 403, 404];
/**
 * How long to wait before each new attempt, in milliseconds. The oEmbed endpoint supports CORS, but
 * a response occasionally comes without the header, which the browser reports as a network error,
 * while the same request goes through a moment later.
 */
const RETRY_DELAYS = [500, 1500];

/**
 * Send a request to the oEmbed endpoint, trying again if it fails for a reason that may be gone in
 * a moment.
 * @param {string} url Request URL.
 * @param {AbortSignal} signal Signal to cancel the request, also between attempts.
 * @param {number[]} [delays] Delays before the attempts left.
 * @returns {Promise<Response>} Response, which is an error only if the video is unavailable.
 * @throws {Error} If the last attempt fails, or the request is canceled.
 */
const fetchWithRetry = async (url, signal, [delay, ...delays] = RETRY_DELAYS) => {
  try {
    const response = await fetch(url, { credentials: 'omit', signal });

    if (response.ok || UNAVAILABLE_STATUSES.includes(response.status)) {
      return response;
    }

    throw new Error(`Failed to check the YouTube video: ${response.status}`);
  } catch (ex) {
    if (delay === undefined || signal.aborted) {
      throw ex;
    }
  }

  await sleep(delay);
  signal.throwIfAborted();

  return fetchWithRetry(url, signal, delays);
};

/**
 * Get the YouTube options for a field. Only a Video field offers YouTube.
 * @param {object} [args] Arguments.
 * @param {MediaField} [args.fieldConfig] Field configuration.
 * @returns {{ enabled: boolean, format: YouTubeOutputFormat }} Options.
 */
export const getYouTubeOptions = ({ fieldConfig } = {}) => {
  const isVideoField = fieldConfig?.widget === 'video';

  const options = isVideoField
    ? getMediaLibraryOptions({ libraryName: 'youtube', fieldConfig })
    : false;

  const format = options ? options.format : undefined;

  return {
    enabled: options !== false,
    format: OUTPUT_FORMATS.includes(format) ? format : 'url',
  };
};

/**
 * Get information about a video through oEmbed, which needs no API key.
 * @param {string} id Video ID.
 * @param {object} [options] Options.
 * @param {AbortSignal} [options.signal] Signal to cancel the request.
 * @returns {Promise<{ title: string, authorName: string, thumbnailURL: string } | undefined>}
 * Information, or `undefined` if the video is unavailable or can’t be embedded.
 * @throws {Error} If it can’t be told, because of a network error, a timeout or a server error.
 */
export const fetchYouTubeVideoInfo = async (id, { signal } = {}) => {
  const thumbnailURL = getYouTubeThumbnailURL(id);

  if (!thumbnailURL) {
    return undefined;
  }

  const params = new URLSearchParams({ format: 'json', url: formatYouTubeVideo({ id }) });

  const response = await fetchWithRetry(
    `${OEMBED_ENDPOINT}?${params}`,
    createRequestSignal(signal),
  );

  if (UNAVAILABLE_STATUSES.includes(response.status)) {
    return undefined;
  }

  const { title, author_name: authorName } = (await response.json()) ?? {};

  return {
    title: typeof title === 'string' ? title : '',
    authorName: typeof authorName === 'string' ? authorName : '',
    thumbnailURL,
  };
};
