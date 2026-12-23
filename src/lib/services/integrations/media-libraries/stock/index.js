import { getMediaLibraryOptions } from '$lib/services/integrations/media-libraries';

import pexels from './pexels';
import picsum from './picsum';
import pixabay from './pixabay';
import unsplash from './unsplash';
import wikimediaCommons from './wikimedia-commons';

/**
 * @import { MediaLibraryService } from '$lib/types/private';
 * @import { MediaField, StockMediaLibrary, StockAssetProviderName } from '$lib/types/public';
 */

/**
 * List of all the supported stock asset providers.
 * @type {Record<StockAssetProviderName, MediaLibraryService>}
 */
export const allStockAssetProviders = {
  pexels,
  picsum,
  pixabay,
  unsplash,
  wikimedia_commons: wikimediaCommons,
};

/**
 * Get the label of the stock asset service with the given ID, e.g. `Unsplash` for `unsplash`.
 * @param {string} serviceId Service ID.
 * @returns {string} Label, or the ID itself for a service the CMS doesn’t know.
 */
export const getStockServiceLabel = (serviceId) =>
  Object.values(allStockAssetProviders).find((service) => service.serviceId === serviceId)
    ?.serviceLabel ?? serviceId;

/**
 * Get normalized stock photo/video media library options.
 * @param {object} [options] Options.
 * @param {MediaField} [options.fieldConfig] Field configuration.
 * @returns {StockMediaLibrary} Options.
 */
export const getStockAssetMediaLibraryOptions = ({ fieldConfig } = {}) => {
  const options = getMediaLibraryOptions({ libraryName: 'stock_assets', fieldConfig });

  // Explicitly disabled
  if (options === false) {
    return { providers: [] };
  }

  const allProviderNames = /** @type {StockAssetProviderName[]} */ (
    Object.keys(allStockAssetProviders)
  );

  const { providers } = options;

  return {
    providers: Array.isArray(providers) ? providers : allProviderNames,
  };
};
