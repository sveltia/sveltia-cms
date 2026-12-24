/* eslint-disable no-restricted-syntax */

import { cmsConfig } from '$lib/services/config';
import { parseMediaSource } from '$lib/services/contents/fields/rich-text/previews/media-sources';
import { decodeURIComponentSafely } from '$lib/services/utils/url';

/**
 * @import { MediaSource } from '$lib/services/contents/fields/rich-text/previews/media-sources';
 */

/**
 * Get the given asset URL in the form it’s stored in a field value, without the site’s base URL.
 * @param {string} url Asset’s public, external or blob URL.
 * @returns {string} URL to compare values with.
 */
export const getComparableAssetURL = (url) => {
  const baseURL = cmsConfig.current?._baseURL;

  return baseURL && !url.startsWith('blob:') ? url.replace(baseURL, '') : url;
};

/**
 * @typedef {object} AssetURLMatch
 * @property {string} url Asset URL matched.
 * @property {string} fragment Fragment of the media URL left out of the match, or an empty string
 * if the whole URL matched.
 * @property {boolean} decoded Whether the media URL holds the asset URL percent-encoded.
 */

/**
 * Find the asset URL the given field value or media URL holds: the URL as is, then decoded, like
 * the `%20` an editor component writes for a space in a body, which is how the CMS itself stores a
 * URL there, and the preview decodes it to find the asset as well. A URL with a fragment, like
 * `/uploads/a.jpg#center`, is then looked up without it, the way the editor finds the asset to
 * display it, see `getAssetByPath()`; the whole URL comes first, as an unencoded file name can
 * contain `#`, like `photo #1.jpg`.
 * @param {string | MediaSource} src Field value, or media URL found in it, as parsed by
 * `parseMediaSource()`.
 * @param {(url: string) => boolean} isAssetURL Function checking whether a URL is one of the asset
 * URLs being looked for.
 * @returns {AssetURLMatch | undefined} Match, if any.
 */
export const matchAssetURL = (src, isAssetURL) => {
  const { url, path, fragment } = typeof src === 'string' ? parseMediaSource(src) : src;

  // The whole URL, then the path without the fragment, if any
  /** @type {[string, string][]} */
  const forms = fragment
    ? [
        [url, ''],
        [path, fragment],
      ]
    : [[url, '']];

  for (const [value, rest] of forms) {
    if (isAssetURL(value)) {
      return { url: value, fragment: rest, decoded: false };
    }

    // Every string value goes through the pre-filter, and only one with a `%` can be decoded
    const decoded = value.includes('%') ? decodeURIComponentSafely(value) : value;

    if (decoded !== value && isAssetURL(decoded)) {
      return { url: decoded, fragment: rest, decoded: true };
    }
  }

  return undefined;
};
