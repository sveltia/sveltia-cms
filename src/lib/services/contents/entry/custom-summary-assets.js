import { waitForAssetURL } from '$lib/services/api/asset-proxy';
import { createGetAsset } from '$lib/services/api/preview-data';

/**
 * @import { Entry, InternalLocaleCode } from '$lib/types/private';
 * @import { ApiAsset } from '$lib/types/public';
 */

/**
 * @typedef {object} SummaryAssetSource
 * @property {Entry} entry Entry whose assets are looked up.
 * @property {string} collectionName Collection name.
 * @property {InternalLocaleCode} locale Locale of the content, which relative paths are resolved
 * against.
 */

/**
 * @typedef {object} SummaryAssets
 * @property {(source: SummaryAssetSource) => void} setSource Set the source of the assets.
 * @property {(path: string) => ApiAsset | undefined} getAsset Get the asset for a path, or
 * `undefined` if the path is empty, the asset isn’t found or the row hasn’t been shown yet.
 * @property {() => void} show Mark the row as shown.
 * @property {() => void} dispose Stop calling `onUpdate`.
 */

/**
 * Create the `getAsset` function of a row’s custom summary. An asset is only looked up once the row
 * has been shown, as looking one up starts fetching its file. Each asset is kept, so rendering the
 * component again doesn’t fetch it again.
 * @param {() => void} onUpdate Function to call when the component has to be rendered again,
 * because the row has been shown or the URL of an asset has changed.
 * @returns {SummaryAssets} Asset loader.
 */
export const createSummaryAssets = (onUpdate) => {
  /** @type {SummaryAssetSource | undefined} */
  let source;
  /** @type {((path: string) => ApiAsset | undefined) | undefined} */
  let lookUp;
  /** @type {Map<string, ApiAsset>} */
  let assets = new Map();
  let shown = false;
  let requested = false;
  let disposed = false;

  return {
    /**
     * Set the entry whose assets are looked up.
     * @param {SummaryAssetSource} next Source.
     */
    setSource: (next) => {
      if (
        source?.entry !== next.entry ||
        source.collectionName !== next.collectionName ||
        source.locale !== next.locale
      ) {
        source = next;
        lookUp = createGetAsset(next);
        assets = new Map();
      }
    },
    /**
     * Get the asset for a path.
     * @param {string} path Asset path.
     * @returns {ApiAsset | undefined} Asset, or `undefined` if the path is empty, the asset isn’t
     * found or the row hasn’t been shown yet.
     */
    getAsset: (path) => {
      if (typeof path !== 'string' || !path) {
        return undefined;
      }

      if (!shown) {
        requested = true;

        return undefined;
      }

      const cached = assets.get(path);

      if (cached) {
        return cached;
      }

      const asset = lookUp?.(path);

      if (asset) {
        const cache = assets;

        cache.set(path, asset);
        waitForAssetURL(asset).then((changed) => {
          // Ignore an asset of an entry the row no longer shows
          if (changed && !disposed && cache === assets) {
            onUpdate();
          }
        });
      }

      return asset;
    },
    /**
     * Mark the row as shown.
     */
    show: () => {
      shown = true;

      if (requested && !disposed) {
        onUpdate();
      }
    },
    /**
     * Stop calling `onUpdate`.
     */
    dispose: () => {
      disposed = true;
    },
  };
};
