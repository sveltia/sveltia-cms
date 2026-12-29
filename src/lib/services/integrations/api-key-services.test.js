import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  findInvalidApiKey,
  getAiServiceEntries,
  getApiKeyServiceGroups,
  getCloudStorageServiceEntries,
  getStockPhotoServiceEntries,
  getVideoSearchServiceEntries,
  getWebSearchServiceEntries,
} from '$lib/services/integrations/api-key-services';
import { getStockAssetMediaLibraryOptions } from '$lib/services/integrations/media-libraries/stock';
import { isYouTubeUsed } from '$lib/services/integrations/media-libraries/youtube/service';

const { s3 } = vi.hoisted(() => ({
  s3: { serviceLabel: 'S3', authType: 'api_key', isEnabled: vi.fn(() => true) },
}));

vi.mock('$lib/services/integrations/media-libraries/cloud', () => ({
  allCloudStorageServices: {
    'aws-s3': s3,
    cloudinary: { serviceLabel: 'Cloudinary', authType: 'widget' },
    uploadcare: { serviceLabel: 'Uploadcare', authType: 'api_key' },
  },
}));
vi.mock('$lib/services/integrations/media-libraries/stock', () => ({
  allStockAssetProviders: {
    pexels: { serviceLabel: 'Pexels', authType: 'api_key' },
    picsum: { serviceLabel: 'Lorem Picsum', authType: 'none' },
    unsplash: { serviceLabel: 'Unsplash', authType: 'api_key' },
  },
  getStockAssetMediaLibraryOptions: vi.fn(() => ({ providers: ['pexels', 'picsum'] })),
}));
vi.mock('$lib/services/integrations/media-libraries/youtube/service', () => ({
  YOUTUBE_SERVICE_ID: 'youtube',
  youtubeSearchService: { serviceLabel: 'YouTube' },
  isYouTubeUsed: vi.fn(() => false),
}));
vi.mock('$lib/services/integrations/ai', () => ({
  getAiServices: vi.fn(() => ({
    openai: { serviceLabel: 'OpenAI GPT', apiKeyPattern: /^sk-/, apiKeyRequired: true },
    'customendpoint:Local': {
      serviceLabel: 'Local',
      apiKeyPattern: /^\S+$/,
      apiKeyRequired: false,
    },
  })),
}));
vi.mock('$lib/services/integrations/translators', () => ({
  machineTranslationServices: {
    deepl: { serviceLabel: 'DeepL', apiKeyPattern: /:fx$/ },
  },
}));

beforeEach(() => {
  s3.isEnabled.mockReturnValue(true);
});

describe('getAiServiceEntries()', () => {
  test('lists the AI services that take an API key', () => {
    expect(getAiServiceEntries().map(([id]) => id)).toEqual(['openai']);
  });
});

describe('getCloudStorageServiceEntries()', () => {
  test('lists the services turned on that take an API key', () => {
    expect(getCloudStorageServiceEntries().map(([id]) => id)).toEqual(['aws-s3', 'uploadcare']);

    s3.isEnabled.mockReturnValue(false);
    expect(getCloudStorageServiceEntries().map(([id]) => id)).toEqual(['uploadcare']);
  });
});

describe('getStockPhotoServiceEntries()', () => {
  test('lists the providers turned on that take an API key', () => {
    expect(getStockPhotoServiceEntries().map(([id]) => id)).toEqual(['pexels']);

    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValueOnce({});
    expect(getStockPhotoServiceEntries()).toEqual([]);
  });
});

describe('getVideoSearchServiceEntries()', () => {
  test('lists YouTube only if a Video field offers it', () => {
    expect(getVideoSearchServiceEntries()).toEqual([]);

    vi.mocked(isYouTubeUsed).mockReturnValueOnce(true);
    expect(getVideoSearchServiceEntries().map(([id]) => id)).toEqual(['youtube']);
  });
});

describe('getWebSearchServiceEntries()', () => {
  test('lists Firecrawl', () => {
    expect(getWebSearchServiceEntries().map(([id]) => id)).toEqual(['firecrawl']);
  });
});

describe('getApiKeyServiceGroups()', () => {
  test('groups the services, leaving out an empty group', () => {
    expect(getApiKeyServiceGroups().map(({ key, entries }) => [key, entries.length])).toEqual([
      ['translators', 1],
      ['ai', 1],
      ['web_search', 1],
      ['cloud_storage', 2],
      ['stock_photos', 1],
    ]);

    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValueOnce({ providers: [] });
    expect(getApiKeyServiceGroups().map(({ key }) => key)).toEqual([
      'translators',
      'ai',
      'web_search',
      'cloud_storage',
    ]);
  });
});

describe('findInvalidApiKey()', () => {
  test('names the first service whose key doesn’t match its pattern', () => {
    const groups = getApiKeyServiceGroups();

    expect(findInvalidApiKey({ deepl: ' abc:fx ', pexels: 'anything' }, groups)).toBeUndefined();
    // An empty key is a removed one
    expect(findInvalidApiKey({ deepl: '  ' }, groups)).toBeUndefined();
    expect(findInvalidApiKey({ deepl: 'abc' }, groups)).toBe('DeepL');
    expect(findInvalidApiKey({ openai: 'abc' }, groups)).toBe('OpenAI GPT');
  });
});
