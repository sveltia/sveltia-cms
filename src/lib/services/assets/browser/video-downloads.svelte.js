import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import { getStockAssetMediaLibraryOptions } from '$lib/services/integrations/media-libraries/stock';
import {
  DEFAULT_MAX_VIDEO_SIZE,
  downloadStockVideo,
} from '$lib/services/integrations/media-libraries/stock/video';

/**
 * @import { AssetMetadataLicense, ExternalAsset, SelectedResource } from '$lib/types/private';
 * @import { MediaField } from '$lib/types/public';
 */

/**
 * What {@link VideoDownloads} work with.
 * @typedef {object} VideoDownloadsOptions
 * @property {string} serviceId ID of the stock asset provider.
 * @property {AssetMetadataLicense} [license] License of the provider, for a video without its own.
 * @property {MediaField} [fieldConfig] Configuration of the field the videos are picked for.
 */

/**
 * Downloads of the stock videos picked in the Select Assets dialog. A video is identified by its
 * download URL. Created with {@link createVideoDownloads}.
 * @typedef {object} VideoDownloads
 * @property {boolean} busy Whether any video is being downloaded.
 * @property {number | undefined} ratio Average ratio downloaded, or `undefined` if nothing is being
 * downloaded or the size of any of the videos is unknown.
 * @property {'video_fetch_failed' | 'video_too_large' | undefined} error Why the last video
 * couldn’t be downloaded.
 * @property {number} maxSize Size limit of a video, in bytes.
 * @property {(url: string) => number} getFailureCount Get the number of times the download of a
 * video has failed, not counting those aborted.
 * @property {(asset: ExternalAsset) => Promise<SelectedResource | undefined>} getResource Download
 * the best file of a video that fits the size limit, or just link to it with the `video_output:
 * url` option. The result is `undefined` if the download has failed or been aborted.
 * @property {(url: string) => void} abort Abort the download of a video, if it’s in progress.
 * @property {() => void} abortAll Abort all the downloads.
 * @property {() => void} clearError Forget the last error.
 */

/**
 * Get the size limit of a stock video. There is always one, as videos can be huge.
 * @param {MediaField} [fieldConfig] Field configuration.
 * @returns {number} Size in bytes.
 */
const getMaxSize = (fieldConfig) => {
  const { max_file_size: maxSize } = getDefaultMediaLibraryOptions({ fieldConfig }).config;

  return Number.isFinite(maxSize) ? /** @type {number} */ (maxSize) : DEFAULT_MAX_VIDEO_SIZE;
};

/**
 * Create the downloads of the stock videos picked in the Select Assets dialog.
 * @param {() => VideoDownloadsOptions} getOptions Function to get the options.
 * @returns {VideoDownloads} Downloads.
 */
export const createVideoDownloads = (getOptions) => {
  /**
   * Controllers to abort the downloads with.
   * @type {Map<string, AbortController>}
   */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const controllers = new Map();
  /**
   * Ratio downloaded of each video in progress, or `undefined` while it’s unknown.
   * @type {Record<string, number | undefined>}
   */
  const progress = $state({});
  /** @type {Record<string, number>} */
  const failures = $state({});
  /** @type {VideoDownloads['error']} */
  let error = $state();

  /**
   * Forget a download.
   * @param {string} url Download URL of the video.
   */
  const remove = (url) => {
    controllers.delete(url);
    delete progress[url];
  };

  /**
   * Abort the download of a video, if it’s in progress.
   * @param {string} url Download URL of the video.
   */
  const abort = (url) => {
    controllers.get(url)?.abort();
    remove(url);
  };

  /**
   * Note that a download has failed.
   * @param {string} url Download URL of the video.
   * @param {VideoDownloads['error']} reason Why.
   */
  const fail = (url, reason) => {
    error = reason;
    failures[url] = (failures[url] ?? 0) + 1;
  };

  return {
    // eslint-disable-next-line jsdoc/require-jsdoc
    get busy() {
      return !!Object.keys(progress).length;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    get ratio() {
      const ratios = Object.values(progress);

      return ratios.length && ratios.every((ratio) => ratio !== undefined)
        ? ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length
        : undefined;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    get error() {
      return error;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    get maxSize() {
      return getMaxSize(getOptions().fieldConfig);
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    getFailureCount: (url) => failures[url] ?? 0,
    // eslint-disable-next-line jsdoc/require-jsdoc
    getResource: async (asset) => {
      const { id, downloadURL: url, fileName, credit, pageURL, renditions = [] } = asset;
      const { serviceId, license, fieldConfig } = getOptions();

      error = undefined;

      if (getStockAssetMediaLibraryOptions({ fieldConfig }).video_output === 'url') {
        return { url, credit };
      }

      const controller = new AbortController();
      const { signal } = controller;

      abort(url);
      controllers.set(url, controller);
      progress[url] = undefined;

      try {
        const result = await downloadStockVideo({
          renditions,
          maxSize: getMaxSize(fieldConfig),
          signal,
          /**
           * Show the progress, unless the download has been aborted.
           * @param {number} ratio Ratio downloaded.
           */
          onProgress: (ratio) => {
            if (!signal.aborted) {
              progress[url] = ratio;
            }
          },
        });

        if (signal.aborted) {
          return undefined;
        }

        if (!result) {
          fail(url, 'video_too_large');

          return undefined;
        }

        const {
          blob,
          rendition: { type },
        } = result;

        const extension = type === 'video/webm' ? 'webm' : 'mp4';

        return {
          url,
          credit,
          source: { service: serviceId, id, url: pageURL },
          license: asset.license ?? license,
          // The server’s type may be wrong, e.g. Wikimedia Commons serves a WebM video as audio
          file: new File([blob], `${fileName.replace(/\.[^.]+$/, '')}.${extension}`, { type }),
        };
      } catch (ex) {
        if (!signal.aborted) {
          fail(url, 'video_fetch_failed');
          // eslint-disable-next-line no-console
          console.error(ex);
        }

        return undefined;
      } finally {
        // An aborted download is already gone, and a newer one of the same video may be there
        if (!signal.aborted) {
          remove(url);
        }
      }
    },
    abort,
    // eslint-disable-next-line jsdoc/require-jsdoc
    abortAll: () => {
      [...controllers.keys()].forEach(abort);
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    clearError: () => {
      error = undefined;
    },
  };
};
