import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config/state';

import uploadcareService, {
  getLibraryOptions,
  getPublicKey,
  isAssetURL,
  isEnabled,
} from './uploadcare';

// Mock dependencies
vi.mock('$lib/services/config/state', () => ({
  cmsConfig: { current: undefined },
}));

vi.mock('@sveltia/utils/misc', () => ({
  sleep: vi.fn(),
}));

vi.mock('$lib/services/assets/file-name', () => ({
  formatFileName: vi.fn((name) => name),
}));

// Setup global fetch mock
global.fetch = vi.fn();

describe('integrations/media-libraries/cloud/uploadcare', () => {
  const mockPublicKey = 'abcdef1234567890abcd';

  beforeEach(async () => {
    vi.clearAllMocks();

    // Mock the cmsConfig to return uploadcare config
    cmsConfig.current = /** @type {any} */ ({
      media_libraries: {
        uploadcare: {
          config: {
            publicKey: mockPublicKey,
          },
        },
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('service configuration', () => {
    it('should have correct service configuration', () => {
      expect(uploadcareService.serviceType).toBe('cloud_storage');
      expect(uploadcareService.serviceId).toBe('uploadcare');
      expect(uploadcareService.serviceLabel).toBe('Uploadcare');
      expect(uploadcareService.serviceURL).toBe('https://uploadcare.com/');
      expect(uploadcareService.showServiceLink).toBe(true);
      expect(uploadcareService.hotlinking).toBe(true);
      expect(uploadcareService.authType).toBe('api_key');
      expect(uploadcareService.developerURL).toBe('https://uploadcare.com/docs/');
      expect(uploadcareService.apiKeyURL).toBe('https://app.uploadcare.com/projects/-/api-keys/');
      expect(uploadcareService.apiKeyPattern).toBeInstanceOf(RegExp);

      expect(uploadcareService.list).toBeDefined();

      expect(uploadcareService.search).toBeDefined();
    });

    it('should offer deletion but not rename or replace, which the API can’t do', () => {
      expect(uploadcareService.delete).toBeTypeOf('function');
      expect(uploadcareService.rename).toBeUndefined();
      expect(uploadcareService.replace).toBeUndefined();
    });

    it('should delete files through the operation in the `cloud-storage` chunk', async () => {
      vi.mocked(fetch).mockResolvedValue(/** @type {any} */ ({ ok: true }));

      await uploadcareService.delete?.(
        [/** @type {any} */ ({ id: 'uuid-1', fileName: 'one.jpg' })],
        { apiKey: 'fedcba0987654321fedc' },
      );

      expect(fetch).toHaveBeenCalledOnce();
    });

    it('should validate public key format', () => {
      const { apiKeyPattern } = uploadcareService;

      if (!apiKeyPattern) {
        throw new Error('apiKeyPattern is not defined');
      }

      expect(apiKeyPattern.test('abcdef1234567890abcd')).toBe(true);
      expect(apiKeyPattern.test('0123456789abcdef0123')).toBe(true);
      expect(apiKeyPattern.test('short')).toBe(false);
      expect(apiKeyPattern.test('123456789012345678901')).toBe(false); // too long (21 chars)
      expect(apiKeyPattern.test('abcdefg1234567890abc')).toBe(false); // contains 'g' (invalid hex)
    });
  });

  describe('getPublicKey', () => {
    it('should return the public key from config', () => {
      const key = getPublicKey();

      expect(key).toBe(mockPublicKey);
    });

    it('should return undefined when config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({});

      const key = getPublicKey();

      expect(key).toBeUndefined();
    });

    it('should return undefined when uploadcare config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {},
      });

      const key = getPublicKey();

      expect(key).toBeUndefined();
    });
  });

  describe('getPublicKey with a field configuration', () => {
    it('should inherit the site-level public key', () => {
      const fieldConfig = /** @type {any} */ ({
        widget: 'file',
        media_libraries: { uploadcare: { settings: { autoFilename: true } } },
      });

      expect(getPublicKey(fieldConfig)).toBe(mockPublicKey);
    });

    it('should prefer the field-level public key', () => {
      const fieldConfig = /** @type {any} */ ({
        widget: 'file',
        media_libraries: { uploadcare: { config: { publicKey: 'field-key' } } },
      });

      expect(getPublicKey(fieldConfig)).toBe('field-key');
    });

    it('should return undefined when the field disables Uploadcare', () => {
      const fieldConfig = /** @type {any} */ ({
        widget: 'file',
        media_libraries: { uploadcare: false },
      });

      expect(getPublicKey(fieldConfig)).toBeUndefined();
    });
  });

  describe('getLibraryOptions', () => {
    it('should return uploadcare library options from media_libraries', () => {
      const options = getLibraryOptions();

      expect(options).toBeDefined();
      expect(/** @type {any} */ (options)?.config?.publicKey).toBe(mockPublicKey);
    });

    it('should return undefined when config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({});

      const options = getLibraryOptions();

      expect(options).toBeUndefined();
    });

    it('should support legacy media_library config', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_library: {
          name: 'uploadcare',
          config: {
            publicKey: 'legacy-public-key',
          },
        },
      });

      const options = getLibraryOptions();

      expect(options).toBeDefined();
      expect(/** @type {any} */ (options)?.config?.publicKey).toBe('legacy-public-key');
    });

    it('should return undefined for non-uploadcare media_library', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_library: {
          name: 'other-service',
          config: {},
        },
      });

      const options = getLibraryOptions();

      expect(options).toBeUndefined();
    });
  });

  describe('isEnabled', () => {
    it('should return true when public key is configured', () => {
      expect(isEnabled()).toBe(true);
    });

    it('should return false when config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(isEnabled()).toBe(false);
    });

    it('should return false when public key is missing', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          uploadcare: {
            config: {},
          },
        },
      });

      expect(isEnabled()).toBe(false);
    });

    it('should return false when uploadcare config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {},
      });

      expect(isEnabled()).toBe(false);
    });

    it('should return true when field-level config is present', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(
        isEnabled(
          /** @type {any} */ ({
            widget: 'file',
            media_libraries: {
              uploadcare: {
                config: {
                  publicKey: mockPublicKey,
                },
              },
            },
          }),
        ),
      ).toBe(true);
    });

    it('should inherit the site-level public key when the field-level config has none', () => {
      expect(
        isEnabled(
          /** @type {any} */ ({
            widget: 'file',
            media_libraries: { uploadcare: { config: { multiple: true } } },
          }),
        ),
      ).toBe(true);
    });

    it('should return false when field-level config has missing public key', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(
        isEnabled(
          /** @type {any} */ ({
            widget: 'file',
            media_libraries: {
              uploadcare: {
                config: {},
              },
            },
          }),
        ),
      ).toBe(false);
    });
  });

  describe('isAssetURL', () => {
    it('should match the default CDN or the configured one', () => {
      expect(uploadcareService).toMatchObject({ isAssetURL });
      expect(isAssetURL('https://ucarecdn.com/uuid/a.jpg')).toBe(true);
      // A project’s own CDN subdomain
      expect(isAssetURL('https://demo.ucarecd.net/uuid/a.jpg')).toBe(true);
      expect(isAssetURL('https://ucarecd.net/uuid/a.jpg')).toBe(false);
      expect(isAssetURL('https://demo.ucarecd.net.example.com/uuid/a.jpg')).toBe(false);
      expect(isAssetURL('https://example.com/a.jpg')).toBe(false);

      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          uploadcare: { config: { publicKey: mockPublicKey, cdnBase: 'https://cdn.example.com' } },
        },
      });

      expect(isAssetURL('https://cdn.example.com/uuid/')).toBe(true);
      expect(isAssetURL('https://ucarecdn.com/uuid/a.jpg')).toBe(false);
      expect(isAssetURL('https://demo.ucarecd.net/uuid/a.jpg')).toBe(false);
    });

    it('should be false when the service is not configured', () => {
      cmsConfig.current = /** @type {any} */ ({});
      expect(isAssetURL('https://ucarecdn.com/uuid/a.jpg')).toBe(false);
    });

    it('should be false when the configured CDN base is not a valid URL', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: { uploadcare: { config: { publicKey: mockPublicKey, cdnBase: 'cdn' } } },
      });
      expect(isAssetURL('https://ucarecdn.com/uuid/a.jpg')).toBe(false);
    });
  });
});
