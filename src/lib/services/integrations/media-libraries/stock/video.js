import { isHttpURL } from '$lib/services/utils/string';

/**
 * @import {
 * AssetMetadataLicense,
 * ExternalAsset,
 * ExternalVideoRendition,
 * } from '$lib/types/private';
 */

/** The largest short side of a video that’s offered, i.e. 1080p in either orientation. */
const MAX_SHORT_SIDE = 1080;
/** The smallest short side of a video that looks fine when it’s played in the list. */
const MIN_PREVIEW_SHORT_SIDE = 360;

/**
 * Size limit of a downloaded video if the site sets none, in bytes. Some videos are hundreds of
 * megabytes even in 1080p, while GitHub, for example, rejects a file over 100 MB.
 */
export const DEFAULT_MAX_VIDEO_SIZE = 100 * 1000 * 1000;

/**
 * Remove the tracking parameters from a URL.
 * @param {string} url URL.
 * @returns {string} URL without the parameters.
 */
export const removeTrackingParams = (url) => {
  const cleanURL = new URL(url);

  [...cleanURL.searchParams.keys()]
    .filter((key) => key.startsWith('utm_'))
    .forEach((key) => cleanURL.searchParams.delete(key));

  return cleanURL.href;
};

/**
 * Get a file of a stock video as a list of one, or none if it can’t be used: without an HTTP(S)
 * URL or dimensions, or larger than 1080p.
 * @param {object} args Arguments, which come from an API response.
 * @param {string} [args.url] File URL.
 * @param {number} [args.width] Width.
 * @param {number} [args.height] Height.
 * @param {number} [args.size] File size in bytes. Ignored if not positive.
 * @param {ExternalVideoRendition['type']} [args.type] MIME type.
 * @returns {ExternalVideoRendition[]} File.
 */
export const getRendition = ({ url, width, height, size, type = 'video/mp4' }) =>
  isHttpURL(url) &&
  width &&
  height &&
  width > 0 &&
  height > 0 &&
  Math.min(width, height) <= MAX_SHORT_SIDE
    ? [
        {
          url: removeTrackingParams(/** @type {string} */ (url)),
          width,
          height,
          type,
          ...(size && size > 0 ? { size } : {}),
        },
      ]
    : [];

/**
 * Create a stock video asset, or nothing if it lacks an ID, page, poster or usable file.
 * @param {object} args Arguments, which come from an API response.
 * @param {number | string} [args.id] Asset ID.
 * @param {string} [args.description] Description.
 * @param {string} [args.posterURL] Poster image URL.
 * @param {string} [args.pageURL] Page URL.
 * @param {number} [args.duration] Duration in seconds.
 * @param {ExternalVideoRendition[]} args.renditions Usable files, in any order.
 * @param {string} args.fileName File name without the extension.
 * @param {AssetMetadataLicense} [args.license] License.
 * @param {(pageURL: string) => string} args.credit Function to create the credit HTML.
 * @returns {ExternalAsset[]} The asset, or an empty array.
 */
export const createStockVideo = ({
  id,
  description,
  posterURL,
  pageURL,
  duration,
  renditions,
  fileName,
  license,
  credit,
}) => {
  if (!id || !renditions.length || !isHttpURL(posterURL) || !isHttpURL(pageURL)) {
    return [];
  }

  // Best first: the largest frame, then the largest file, which has the better quality
  const files = [...renditions].sort(
    (a, b) => b.width * b.height - a.width * a.height || (b.size ?? 0) - (a.size ?? 0),
  );

  return [
    {
      id: String(id),
      description: description || fileName,
      previewURL: /** @type {string} */ (posterURL),
      downloadURL: files[0].url,
      fileName: `${fileName}.${files[0].type === 'video/webm' ? 'webm' : 'mp4'}`,
      kind: 'video',
      credit: credit(/** @type {string} */ (pageURL)),
      pageURL,
      ...(duration && duration > 0 ? { duration } : {}),
      ...(license ? { license } : {}),
      renditions: files,
    },
  ];
};

/**
 * Get the URL of the file to play in the list, which is small, so the smallest file that still
 * looks fine there is enough.
 * @param {ExternalVideoRendition[]} renditions Files, best first. There is always one.
 * @returns {string} URL.
 */
export const getVideoPreviewURL = (renditions) =>
  (
    renditions.findLast(({ width, height }) => Math.min(width, height) >= MIN_PREVIEW_SHORT_SIDE) ??
    renditions[0]
  ).url;

/**
 * Read the body of a response, giving up once it turns out to be larger than allowed.
 * @param {Response} response Response.
 * @param {object} args Arguments.
 * @param {number} args.maxSize Maximum size in bytes.
 * @param {number} [args.total] Expected size in bytes, to report the progress against.
 * @param {(ratio: number) => void} [args.onProgress] Function called with the ratio downloaded.
 * @returns {Promise<Blob | undefined>} Blob, or `undefined` if the file is too large.
 */
const readBody = async (response, { maxSize, total, onProgress }) => {
  if (!response.body) {
    const blob = await response.blob();

    return blob.size > maxSize ? undefined : blob;
  }

  let received = 0;
  let tooLarge = false;

  const counter = new TransformStream({
    /**
     * Count the bytes passing through.
     * @param {Uint8Array} chunk Chunk.
     * @param {TransformStreamDefaultController<Uint8Array>} controller Controller.
     */
    transform: (chunk, controller) => {
      received += chunk.byteLength;

      if (received > maxSize) {
        tooLarge = true;
        controller.error(new Error('The file is too large.'));

        return;
      }

      if (total) {
        onProgress?.(Math.min(received / total, 1));
      }

      controller.enqueue(chunk);
    },
  });

  try {
    return await new Response(response.body.pipeThrough(counter)).blob();
  } catch (ex) {
    if (tooLarge) {
      return undefined;
    }

    throw ex;
  }
};

/**
 * Download the best file of a stock video that fits the size limit, going down in size as needed.
 * A file whose size is known, even roughly, isn’t requested if it’s too large. Otherwise the
 * `Content-Length` header is checked, which the browser exposes to a cross-origin request, and the
 * download is abandoned as soon as it turns out to be too large.
 * @param {object} args Arguments.
 * @param {ExternalVideoRendition[]} args.renditions Files, best first.
 * @param {number} [args.maxSize] Maximum size in bytes.
 * @param {AbortSignal} [args.signal] Signal to abort the download with.
 * @param {(ratio: number) => void} [args.onProgress] Function called with the ratio downloaded.
 * @returns {Promise<{ blob: Blob, rendition: ExternalVideoRendition } | undefined>} File, or
 * `undefined` if none fits.
 * @throws {Error} When a request fails or the download is aborted.
 */
export const downloadStockVideo = async ({
  renditions,
  maxSize = Infinity,
  signal,
  onProgress,
}) => {
  const [rendition, ...rest] = renditions;

  if (!rendition) {
    return undefined;
  }

  const { url, size } = rendition;
  const next = { renditions: rest, maxSize, signal, onProgress };

  if (size !== undefined && size > maxSize) {
    return downloadStockVideo(next);
  }

  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`The response returned with HTTP status ${response.status}.`);
  }

  const length = Number(response.headers.get('content-length')) || undefined;

  if (length && length > maxSize) {
    await response.body?.cancel();

    return downloadStockVideo(next);
  }

  const blob = await readBody(response, { maxSize, total: length ?? size, onProgress });

  return blob ? { blob, rendition } : downloadStockVideo(next);
};
