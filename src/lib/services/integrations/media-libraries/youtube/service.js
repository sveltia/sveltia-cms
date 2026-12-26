import { isObject } from '@sveltia/utils/object';

import { customComponentRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config/state';
import { getYouTubeOptions } from '$lib/services/integrations/media-libraries/youtube';

/**
 * @import { MediaLibraryService } from '$lib/types/private';
 */

/**
 * ID the YouTube Data API key is stored under.
 */
export const YOUTUBE_SERVICE_ID = 'youtube';

/**
 * YouTube search, described like the other services taking an API key. There is no key pattern, as
 * Google doesn’t document its key formats.
 */
export const youtubeSearchService = /** @type {MediaLibraryService} */ (
  /** @type {unknown} */ ({
    serviceId: YOUTUBE_SERVICE_ID,
    serviceLabel: 'YouTube',
    apiKeyURL: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
  })
);

/**
 * Check whether any Video field offers YouTube, so the API key for searching it is of any use. The
 * whole configuration is looked through, along with the custom editor components, as a field can be
 * nested anywhere.
 * @returns {boolean} Result.
 */
export const isYouTubeUsed = () => {
  const seen = new WeakSet();

  /**
   * Check a node of the configuration and everything in it.
   * @param {any} node Node.
   * @returns {boolean} Result.
   */
  const check = (node) => {
    if ((!Array.isArray(node) && !isObject(node)) || seen.has(node)) {
      return false;
    }

    seen.add(node);

    const field = /** @type {any} */ (node);

    return (
      (field.widget === 'video' && getYouTubeOptions({ fieldConfig: field }).enabled) ||
      Object.values(field).some(check)
    );
  };

  return check(cmsConfig.current) || check([...customComponentRegistry.values()]);
};
