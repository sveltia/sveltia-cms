import { replaceTemplateTags } from '$lib/services/common/template/tags';
import { cmsConfig } from '$lib/services/config';
import { getAssetThumbnailTemplate } from '$lib/services/integrations/media-libraries/default';
import { RASTER_IMAGE_TYPES } from '$lib/services/utils/media/image';
import { isValidImage } from '$lib/services/utils/media/image/validate';
import { parseMediaType } from '$lib/services/utils/media-type';
import { createConcurrencyLimiter } from '$lib/services/utils/scheduling';

/**
 * @import { Asset } from '$lib/types/private';
 */

/**
 * How long to wait for a thumbnail from the site, in milliseconds, including reading it.
 */
const TIMEOUT = 5000;
/**
 * Limit the thumbnails requested from the site at the same time. The latest request goes first, as
 * with the generated thumbnails.
 */
const limitRequests = createConcurrencyLimiter(8, { lastInFirstOut: true });
/**
 * Whether the site couldn’t be reached, e.g. because it’s down or doesn’t allow cross-origin
 * requests. No more requests are sent until the page is reloaded, so that every thumbnail doesn’t
 * have to wait for a request that’s going to fail.
 */
let unreachable = false;

/* v8 ignore next */
/**
 * Forget that the site couldn’t be reached. This is used in tests to reset the state.
 */
export const _resetSiteThumbnailState = () => {
  unreachable = false;
};

/**
 * Request a thumbnail image from the site.
 * @param {string} url URL.
 * @returns {Promise<Blob | undefined>} Raster image, or `undefined` if the site doesn’t have one or
 * couldn’t be reached.
 */
const requestThumbnail = async (url) => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
    const type = parseMediaType(response.headers.get('Content-Type'));

    // Anything but a raster image is refused, as the blob gets an object URL with the CMS’s origin,
    // where a document, e.g. SVG or HTML, could run script
    if (!response.ok || !(/** @type {string[]} */ (RASTER_IMAGE_TYPES).includes(type))) {
      return undefined;
    }

    const blob = await response.blob();

    return blob.slice(0, blob.size, type);
  } catch {
    unreachable = true;

    return undefined;
  }
};

/**
 * Get the pre-built thumbnail of the given asset from the site, if the site provides them with the
 * `thumbnail` option. This never throws.
 * @param {Asset} asset Asset.
 * @returns {Promise<Blob | undefined>} Thumbnail, checked to be a raster image that can be decoded,
 * or `undefined` if there is none.
 */
export const fetchSiteThumbnail = async (asset) => {
  const { sha, file, handle, blobURL, unsaved, workflow } = asset;
  const template = getAssetThumbnailTemplate();

  // A file that’s already at hand needs no request, and one not yet published isn’t on the site
  if (!template || unreachable || file || handle || blobURL || unsaved || workflow) {
    return undefined;
  }

  const url = URL.parse(
    replaceTemplateTags(template, () => sha),
    cmsConfig.current?._baseURL || undefined,
  );

  if (!url) {
    return undefined;
  }

  return limitRequests(
    async () => {
      // The site may have failed to respond while this request was queued
      const blob = unreachable ? undefined : await requestThumbnail(url.href);

      // A bad image must not be returned, as it would be cached for good
      return blob && (await isValidImage(/** @type {File} */ (blob))) ? blob : undefined;
    },
    { key: sha },
  );
};

/**
 * Make the queued request for the thumbnail of the given file, if any, the next one to be sent.
 * @param {string} sha Git object ID (SHA-1 hash) of the file.
 */
export const prioritizeSiteThumbnail = (sha) => {
  limitRequests.prioritize(sha);
};
