import { getAiServices } from '$lib/services/integrations/ai';
import { allCloudStorageServices } from '$lib/services/integrations/media-libraries/cloud';
import {
  allStockAssetProviders,
  getStockAssetMediaLibraryOptions,
} from '$lib/services/integrations/media-libraries/stock';
import {
  isYouTubeUsed,
  YOUTUBE_SERVICE_ID,
  youtubeSearchService,
} from '$lib/services/integrations/media-libraries/youtube/service';
import { machineTranslationServices } from '$lib/services/integrations/translators';
import { firecrawl } from '$lib/services/integrations/web-search/firecrawl';
import { isInvalidApiKey } from '$lib/services/user/api-keys';

/**
 * @import {
 * AiService,
 * MediaLibraryService,
 * TranslationService,
 * WebSearchService,
 * } from '$lib/types/private';
 */

/**
 * Services that take an API key, listed together, e.g. the translation services.
 * @typedef {object} ApiKeyServiceGroup
 * @property {string} key Key, e.g. `translators`.
 * @property {string} titleKey Message key of the group’s title.
 * @property {string} fieldLabelKey Message key of a service’s field label, which takes the service
 * name as `service`.
 * @property {[string, AiService | MediaLibraryService | TranslationService | WebSearchService][]}
 * entries Services,
 * with their IDs.
 */

/**
 * Get the AI services that take an API key: the built-in ones, and the custom endpoints in the
 * `ai_providers` option that ask for one.
 * @returns {[string, AiService][]} Services, with their IDs.
 */
export const getAiServiceEntries = () =>
  Object.entries(getAiServices()).filter(([, { apiKeyRequired }]) => apiKeyRequired);

/**
 * Get the cloud storage services the CMS configuration turns on, which take an API key. Cloudinary
 * signs in with its own widget instead.
 * @returns {[string, MediaLibraryService][]} Services, with their IDs.
 */
export const getCloudStorageServiceEntries = () =>
  Object.entries(allCloudStorageServices).filter(
    ([, { isEnabled, authType }]) => (isEnabled?.() ?? true) && authType !== 'widget',
  );

/**
 * Get the stock photo services the CMS configuration turns on, which take an API key. Lorem Picsum
 * and Wikimedia Commons need none.
 * @returns {[string, MediaLibraryService][]} Services, with their IDs.
 */
export const getStockPhotoServiceEntries = () => {
  const { providers = [] } = getStockAssetMediaLibraryOptions();

  return Object.entries(allStockAssetProviders).filter(
    ([serviceId, { authType }]) =>
      providers.includes(/** @type {any} */ (serviceId)) && authType !== 'none',
  );
};

/**
 * Get the video search services the CMS configuration turns on, which take an API key: YouTube, if
 * any Video field offers it.
 * @returns {[string, MediaLibraryService][]} Services, with their IDs.
 */
export const getVideoSearchServiceEntries = () =>
  isYouTubeUsed() ? [[YOUTUBE_SERVICE_ID, youtubeSearchService]] : [];

/**
 * Get the services the AI Assistant searches the web with.
 * @returns {[string, WebSearchService][]} Services, with their IDs.
 */
export const getWebSearchServiceEntries = () => [[firecrawl.serviceId, firecrawl]];

/**
 * Get the services that take an API key, in groups, leaving out the groups with none turned on.
 * @returns {ApiKeyServiceGroup[]} Groups.
 */
export const getApiKeyServiceGroups = () =>
  /** @type {ApiKeyServiceGroup[]} */ ([
    {
      key: 'translators',
      titleKey: 'prefs.i18n.translators.api_keys.title',
      fieldLabelKey: 'prefs.i18n.translators.field_label',
      entries: Object.entries(machineTranslationServices),
    },
    {
      key: 'ai',
      titleKey: 'prefs.ai.api_keys.title',
      fieldLabelKey: 'prefs.ai.field_label',
      entries: getAiServiceEntries(),
    },
    {
      key: 'web_search',
      titleKey: 'prefs.ai.web_search.api_keys.title',
      fieldLabelKey: 'prefs.ai.web_search.field_label',
      entries: getWebSearchServiceEntries(),
    },
    {
      key: 'cloud_storage',
      titleKey: 'prefs.assets.cloud_storage.api_keys.title',
      fieldLabelKey: 'prefs.assets.cloud_storage.field_label',
      entries: getCloudStorageServiceEntries(),
    },
    {
      key: 'stock_photos',
      titleKey: 'prefs.assets.stock_photos.api_keys.title',
      fieldLabelKey: 'prefs.assets.stock_photos.field_label',
      entries: getStockPhotoServiceEntries(),
    },
    {
      key: 'youtube',
      titleKey: 'prefs.assets.youtube.api_keys.title',
      fieldLabelKey: 'prefs.assets.youtube.field_label',
      entries: getVideoSearchServiceEntries(),
    },
  ]).filter(({ entries }) => entries.length);

/**
 * Find an API key that doesn’t match the pattern its service expects.
 * @param {Record<string, string>} apiKeys API keys by service ID. Empty ones are ignored.
 * @param {ApiKeyServiceGroup[]} groups Services the keys are for.
 * @returns {string | undefined} Label of the first service whose key is wrong, if any.
 */
export const findInvalidApiKey = (apiKeys, groups) =>
  groups
    .flatMap(({ entries }) => entries)
    .find(([serviceId, { apiKeyPattern }]) =>
      isInvalidApiKey(apiKeys[serviceId]?.trim() ?? '', apiKeyPattern),
    )?.[1].serviceLabel;
