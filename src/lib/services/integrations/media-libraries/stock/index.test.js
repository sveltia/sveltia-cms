import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getStockAssetMediaLibraryOptions, getStockServiceLabel } from '.';

// Mock all dependencies
vi.mock('$lib/services/integrations/media-libraries', () => ({
  getMediaLibraryOptions: vi.fn(),
}));

vi.mock('./pexels', () => ({
  default: { name: 'Pexels', serviceId: 'pexels', serviceLabel: 'Pexels' },
}));
vi.mock('./picsum', () => ({ default: { name: 'Lorem Picsum' } }));
vi.mock('./pixabay', () => ({ default: { name: 'Pixabay' } }));
vi.mock('./wikimedia-commons', () => ({ default: { name: 'Wikimedia Commons' } }));

describe('integrations/media-libraries/stock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getStockServiceLabel', () => {
    it('should get the label of a service, or its ID if unknown', () => {
      expect(getStockServiceLabel('pexels')).toBe('Pexels');
      // No longer supported, but still in the metadata of existing assets
      expect(getStockServiceLabel('unsplash')).toBe('Unsplash');
      expect(getStockServiceLabel('shutterstock')).toBe('shutterstock');
    });
  });

  describe('getStockAssetMediaLibraryOptions', () => {
    it('keeps the `video_output` option only for linked videos', async () => {
      const { getMediaLibraryOptions } = await import('$lib/services/integrations/media-libraries');
      const getMock = vi.mocked(getMediaLibraryOptions);

      getMock.mockReturnValue({ video_output: 'url', providers: [] });
      expect(getStockAssetMediaLibraryOptions()).toEqual({ providers: [], video_output: 'url' });

      getMock.mockReturnValue({ video_output: 'file', providers: [] });
      expect(getStockAssetMediaLibraryOptions()).toEqual({ providers: [] });
    });

    it('should return all providers when no config is provided', async () => {
      const { getMediaLibraryOptions } = await import('$lib/services/integrations/media-libraries');
      const getMock = vi.mocked(getMediaLibraryOptions);

      getMock.mockReturnValue({});

      const result = getStockAssetMediaLibraryOptions();

      expect(result).toEqual({
        providers: ['pexels', 'picsum', 'pixabay', 'wikimedia_commons'],
      });
    });

    it('should return configured providers from field config', async () => {
      const { getMediaLibraryOptions } = await import('$lib/services/integrations/media-libraries');
      const getMock = vi.mocked(getMediaLibraryOptions);

      getMock.mockReturnValue({
        providers: ['pexels'],
      });

      const fieldConfig = /** @type {any} */ ({
        media_libraries: {
          stock_assets: {
            providers: ['pexels'],
          },
        },
      });

      const result = getStockAssetMediaLibraryOptions({ fieldConfig });

      expect(getMock).toHaveBeenCalledWith({ libraryName: 'stock_assets', fieldConfig });
      expect(result).toEqual({
        providers: ['pexels'],
      });
    });

    it('should return providers from site config', async () => {
      const { getMediaLibraryOptions } = await import('$lib/services/integrations/media-libraries');
      const getMock = vi.mocked(getMediaLibraryOptions);

      getMock.mockReturnValue({
        providers: ['pexels', 'pixabay'],
      });

      const result = getStockAssetMediaLibraryOptions();

      expect(result).toEqual({
        providers: ['pexels', 'pixabay'],
      });
    });

    it('should fallback to all providers when providers is not an array', async () => {
      const { getMediaLibraryOptions } = await import('$lib/services/integrations/media-libraries');
      const getMock = vi.mocked(getMediaLibraryOptions);

      getMock.mockReturnValue({
        providers: 'not-an-array',
      });

      const fieldConfig = /** @type {any} */ ({
        media_libraries: {
          stock_assets: {
            providers: 'not-an-array',
          },
        },
      });

      const result = getStockAssetMediaLibraryOptions({ fieldConfig });

      expect(result).toEqual({
        providers: ['pexels', 'picsum', 'pixabay', 'wikimedia_commons'],
      });
    });

    it('should fallback to all providers when no providers are configured', async () => {
      const { getMediaLibraryOptions } = await import('$lib/services/integrations/media-libraries');
      const getMock = vi.mocked(getMediaLibraryOptions);

      getMock.mockReturnValue({
        some_other_config: true,
      });

      const result = getStockAssetMediaLibraryOptions();

      expect(result).toEqual({
        providers: ['pexels', 'picsum', 'pixabay', 'wikimedia_commons'],
      });
    });

    it('should return empty providers when stock_assets is explicitly disabled', async () => {
      const { getMediaLibraryOptions } = await import('$lib/services/integrations/media-libraries');
      const getMock = vi.mocked(getMediaLibraryOptions);

      getMock.mockReturnValue(/** @type {any} */ (false));

      const fieldConfig = /** @type {any} */ ({
        media_libraries: {
          stock_assets: false,
        },
      });

      const result = getStockAssetMediaLibraryOptions({ fieldConfig });

      expect(result).toEqual({
        providers: [],
      });
    });
  });
});
