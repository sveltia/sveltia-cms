import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config/state';

import cloudinaryService, {
  FRAME_ORIGIN,
  getCloudConfig,
  getLibraryOptions,
  getMergedLibraryOptions,
  getSelectedResources,
  getWidgetConfig,
  isAssetURL,
  isEnabled,
  isExpectedSource,
  optionCacheMap,
  parseMessage,
} from './cloudinary';

// Mock dependencies while preserving the real writable implementation used by the module.
vi.mock('$lib/services/config/state', () => ({
  cmsConfig: { current: undefined },
}));

describe('integrations/media-libraries/cloud/cloudinary', () => {
  const mockCloudName = 'test-cloud';
  const mockApiKey = '123456789012345';

  beforeEach(async () => {
    vi.clearAllMocks();

    // Mock the cmsConfig to return cloudinary config
    cmsConfig.current = /** @type {any} */ ({
      media_libraries: {
        cloudinary: {
          config: {
            cloud_name: mockCloudName,
            api_key: mockApiKey,
          },
        },
      },
    });

    // Mock crypto.subtle.digest
    vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(
      new Uint8Array([
        0x6a, 0x09, 0xe6, 0x67, 0xbb, 0x67, 0xae, 0x85, 0x84, 0xca, 0xa7, 0x3b, 0x3c, 0x6e, 0xf3,
        0x72,
      ]).buffer,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('service configuration', () => {
    it('should have correct service configuration', () => {
      expect(cloudinaryService.serviceType).toBe('cloud_storage');
      expect(cloudinaryService.serviceId).toBe('cloudinary');
      expect(cloudinaryService.serviceLabel).toBe('Cloudinary');
      expect(cloudinaryService.serviceURL).toBe('https://cloudinary.com/');
      expect(cloudinaryService.showServiceLink).toBe(true);
      expect(cloudinaryService.hotlinking).toBe(true);
      expect(cloudinaryService.authType).toBe('widget');
      expect(cloudinaryService.developerURL).toBe('https://cloudinary.com/documentation/');
      expect(cloudinaryService.apiKeyURL).toBe('https://console.cloudinary.com/settings/api-keys');
      expect(cloudinaryService.apiKeyPattern).toBeInstanceOf(RegExp);
      // eslint-disable-next-line import-x/no-named-as-default-member
      expect(cloudinaryService.isEnabled).toBeDefined();
    });

    it('should validate API key format', () => {
      const { apiKeyPattern } = cloudinaryService;

      if (!apiKeyPattern) {
        throw new Error('apiKeyPattern is not defined');
      }

      // Valid API keys (15+ alphanumeric, underscore, or hyphen chars)
      expect(apiKeyPattern.test('abc123DEF456ghi')).toBe(true);
      expect(apiKeyPattern.test('ABCDEFGHIJKLMNOPQRSTUVWXY_Z')).toBe(true);
      expect(apiKeyPattern.test('123456789012345')).toBe(true);
      expect(apiKeyPattern.test('key-with_hyphens123')).toBe(true);

      // Invalid API keys
      expect(apiKeyPattern.test('short')).toBe(false); // too short (< 15 chars)
      expect(apiKeyPattern.test('abc!@#$%^&*()1234567890123')).toBe(false); // invalid chars
      expect(apiKeyPattern.test('has spaces here')).toBe(false); // spaces not allowed
    });
  });

  describe('getCloudConfig', () => {
    it('should return cloudinary config from media_libraries', () => {
      const config = getCloudConfig();

      expect(config.cloudName).toBe(mockCloudName);
      expect(config.apiKey).toBe(mockApiKey);
    });

    it('should return empty object when config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({});

      const config = getCloudConfig();

      expect(config).toEqual({});
    });

    it('should return empty object when cloudinary config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {},
      });

      const config = getCloudConfig();

      expect(config).toEqual({});
    });

    it('should support legacy media_library config', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_library: {
          name: 'cloudinary',
          config: {
            cloud_name: 'legacy-cloud',
            api_key: 'legacy-api-key',
          },
        },
      });

      const config = getCloudConfig();

      expect(config.cloudName).toBe('legacy-cloud');
      expect(config.apiKey).toBe('legacy-api-key');
    });
  });

  describe('getCloudConfig with a field configuration', () => {
    it('should merge the field-level config over the site-level one', () => {
      const fieldConfig = /** @type {any} */ ({
        widget: 'image',
        media_libraries: { cloudinary: { config: { cloud_name: 'field-cloud' } } },
      });

      expect(getCloudConfig(fieldConfig)).toEqual({
        cloudName: 'field-cloud',
        apiKey: mockApiKey,
      });
    });

    it('should inherit the site-level credentials', () => {
      const fieldConfig = /** @type {any} */ ({
        widget: 'image',
        media_libraries: { cloudinary: { output_filename_only: true } },
      });

      expect(getCloudConfig(fieldConfig)).toEqual({
        cloudName: mockCloudName,
        apiKey: mockApiKey,
      });
    });

    it('should return empty object when the field disables Cloudinary', () => {
      const fieldConfig = /** @type {any} */ ({
        widget: 'image',
        media_libraries: { cloudinary: false },
      });

      expect(getCloudConfig(fieldConfig)).toEqual({});
    });
  });

  describe('getLibraryOptions', () => {
    it('should return cloudinary library options from media_libraries', () => {
      const options = getLibraryOptions();

      expect(options).toBeDefined();
      expect(/** @type {any} */ (options)?.config?.cloud_name).toBe(mockCloudName);
      expect(/** @type {any} */ (options)?.config?.api_key).toBe(mockApiKey);
    });

    it('should return undefined when config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({});

      const options = getLibraryOptions();

      expect(options).toBeUndefined();
    });

    it('should support legacy media_library config', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_library: {
          name: 'cloudinary',
          config: {
            cloud_name: 'legacy-cloud',
            api_key: 'legacy-api-key',
          },
        },
      });

      const options = getLibraryOptions();

      expect(options).toBeDefined();
      expect(/** @type {any} */ (options)?.config?.cloud_name).toBe('legacy-cloud');
    });

    it('should return undefined for non-cloudinary media_library', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_library: {
          name: 'other-service',
          config: {},
        },
      });

      const options = getLibraryOptions();

      expect(options).toBeUndefined();
    });

    it('should accept media_library config without name when site config has cloudinary media_library', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_library: {
          name: 'cloudinary',
          config: {
            cloud_name: 'site-cloud',
            api_key: 'site-key',
          },
        },
      });

      const fieldConfig = /** @type {any} */ ({
        media_library: {
          // No name property - should fall back to site config check
          config: {
            cloud_name: 'field-cloud',
            api_key: 'field-key',
          },
        },
      });

      const options = getLibraryOptions(fieldConfig);

      expect(options).toBeDefined();
      expect(/** @type {any} */ (options)?.config?.cloud_name).toBe('field-cloud');
    });

    it('should not accept media_library config without name when site config uses another library', () => {
      cmsConfig.current = /** @type {any} */ ({ media_library: { name: 'uploadcare' } });

      const fieldConfig = /** @type {any} */ ({
        media_library: { config: { cloud_name: 'field-cloud' } },
      });

      expect(getLibraryOptions(fieldConfig)).toBeUndefined();
    });

    it('should return undefined when no config is available at all', () => {
      cmsConfig.current = undefined;

      expect(getLibraryOptions()).toBeUndefined();
    });
  });

  describe('getWidgetConfig', () => {
    beforeEach(() => {
      optionCacheMap.clear();
    });

    it('passes the supported options on, with the field’s options taking precedence', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: mockCloudName,
              api_key: mockApiKey,
              multiple: false,
              max_files: 5,
              folder: { path: 'photos' },
              theme: { palette: {} },
            },
          },
        },
      });

      const fieldConfig = /** @type {any} */ ({ name: 'image', widget: 'image', max: 3 });

      // An Image field shows images only
      expect(getWidgetConfig({ fieldConfig, kind: 'image', multiple: true })).toEqual({
        theme: { palette: {} },
        multiple: true,
        max_files: 3,
        folder: { path: 'photos', resource_type: 'image' },
      });
      // The site’s limit applies without the field’s own
      expect(getWidgetConfig()).toEqual({
        theme: { palette: {} },
        multiple: false,
        max_files: 5,
        folder: { path: 'photos', resource_type: undefined },
      });
    });

    it('falls back to the defaults', () => {
      // A File field shows every type of file, rather than the raw files only
      expect(getWidgetConfig()).toEqual({
        multiple: false,
        max_files: 20,
        folder: { path: '', resource_type: undefined },
      });
    });

    it('keeps the configured resource type', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: { config: { cloud_name: mockCloudName, folder: { resource_type: 'video' } } },
        },
      });

      // Even for an Image field, the configured type wins
      expect(getWidgetConfig({ kind: 'image' }).folder).toEqual({
        path: '',
        resource_type: 'video',
      });
    });
  });

  describe('getSelectedResources', () => {
    beforeEach(() => {
      optionCacheMap.clear();
    });

    it('prefers the transformed URL by default', () => {
      expect(
        getSelectedResources([
          {
            public_id: 'a',
            secure_url: 'https://res.cloudinary.com/demo/a.png',
            derived: [{ secure_url: 'https://res.cloudinary.com/demo/c_fill/a.png' }],
          },
          { public_id: 'b', secure_url: 'https://res.cloudinary.com/demo/b.png' },
        ]),
      ).toEqual([
        { url: 'https://res.cloudinary.com/demo/c_fill/a.png' },
        { url: 'https://res.cloudinary.com/demo/b.png' },
      ]);
    });

    it('outputs the file name only, as configured for the field', () => {
      const fieldConfig = /** @type {any} */ ({
        name: 'image',
        widget: 'image',
        media_libraries: { cloudinary: { output_filename_only: true } },
      });

      // The folder is kept, and the name isn’t percent-encoded, as with Decap CMS
      expect(
        getSelectedResources(
          [
            {
              public_id: 'blog/my hero',
              format: 'png',
              secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/blog/my%20hero.png',
            },
            // A raw file has no format, as its public ID has the extension already
            {
              public_id: 'docs/guide.txt',
              secure_url: 'https://res.cloudinary.com/demo/raw/upload/v1/docs/guide.txt',
            },
          ],
          fieldConfig,
        ),
      ).toEqual([{ url: 'blog/my hero.png' }, { url: 'docs/guide.txt' }]);
    });

    it('outputs the original URL if transformations aren’t used', () => {
      const fieldConfig = /** @type {any} */ ({
        name: 'photo',
        widget: 'image',
        media_libraries: { cloudinary: { use_transformations: false } },
      });

      expect(
        getSelectedResources(
          [
            {
              public_id: 'b',
              secure_url: 'https://res.cloudinary.com/demo/b.png',
              derived: [{ secure_url: 'https://res.cloudinary.com/demo/c_fill/b.png' }],
            },
          ],
          fieldConfig,
        ),
      ).toEqual([{ url: 'https://res.cloudinary.com/demo/b.png' }]);
    });
  });

  describe('getSelectedResources with unexpected data', () => {
    beforeEach(() => {
      optionCacheMap.clear();
    });

    const valid = { public_id: 'a', secure_url: 'https://res.cloudinary.com/demo/a.png' };

    it('returns nothing unless the assets are a list', () => {
      expect(getSelectedResources(undefined)).toEqual([]);
      expect(getSelectedResources(null)).toEqual([]);
      expect(getSelectedResources('https://example.com/a.png')).toEqual([]);
      expect(getSelectedResources({ 0: valid })).toEqual([]);
      expect(getSelectedResources([null, 42, 'a', []])).toEqual([]);
    });

    it('leaves out assets without an HTTPS URL', () => {
      const urls = [
        // eslint-disable-next-line no-script-url
        'javascript:alert(1)',
        'http://res.cloudinary.com/demo/a.png',
        'data:text/html,x',
        'https://',
        '/a.png',
        ['https://res.cloudinary.com/demo/a.png'],
        undefined,
      ];

      expect(getSelectedResources(urls.map((url) => ({ secure_url: url })))).toEqual([]);
      expect(
        getSelectedResources([
          // eslint-disable-next-line no-script-url
          { ...valid, derived: [{ secure_url: 'javascript:alert(1)' }] },
          { ...valid, derived: [{ secure_url: 42 }] },
          valid,
        ]),
      ).toEqual([{ url: valid.secure_url }]);
    });

    it('leaves out assets without a valid public ID if the file name is output', () => {
      const fieldConfig = /** @type {any} */ ({
        name: 'image',
        widget: 'image',
        media_libraries: { cloudinary: { output_filename_only: true } },
      });

      expect(
        getSelectedResources(
          [{}, { public_id: '' }, { public_id: 42 }, { public_id: 'a', format: {} }, valid],
          fieldConfig,
        ),
      ).toEqual([{ url: 'a' }]);
    });
  });

  describe('isExpectedSource', () => {
    const frameWindow = /** @type {Window} */ (/** @type {unknown} */ ({}));
    const otherWindow = /** @type {Window} */ (/** @type {unknown} */ ({}));
    /**
     * Create a message event.
     * @param {any} source Sender.
     * @returns {MessageEvent} Event.
     */
    const createEvent = (source) => /** @type {MessageEvent} */ ({ source });

    it('accepts any message from the widget frame', () => {
      ['login', 'ML_WIDGET_INSERT_DATA', 'ML_WIDGET_HIDE'].forEach((type) => {
        expect(isExpectedSource(createEvent(frameWindow), type, frameWindow)).toBe(true);
      });
    });

    it('rejects a message that inserts files or hides the widget from another window', () => {
      ['ML_WIDGET_INSERT_DATA', 'ML_WIDGET_HIDE'].forEach((type) => {
        expect(isExpectedSource(createEvent(otherWindow), type, frameWindow)).toBe(false);
        expect(isExpectedSource(createEvent(null), type, undefined)).toBe(false);
        expect(isExpectedSource(createEvent(null), type, null)).toBe(false);
      });
    });

    it('accepts the login message from any window, such as the sign-in tab', () => {
      expect(isExpectedSource(createEvent(otherWindow), 'login', frameWindow)).toBe(true);
      expect(isExpectedSource(createEvent(null), 'login', undefined)).toBe(true);
    });
  });

  describe('getMergedLibraryOptions', () => {
    beforeEach(() => {
      // Clear the cache before each test
      optionCacheMap.clear();
    });

    it('should return site config when field config has no cloudinary options', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: 'site-cloud',
              api_key: 'site-key',
            },
          },
        },
      });

      const merged = getMergedLibraryOptions(/** @type {any} */ ({}));

      expect(merged.config?.cloud_name).toBe('site-cloud');
      expect(merged.config?.api_key).toBe('site-key');
    });

    it('should merge site and field config when both have cloudinary options', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: 'site-cloud',
              api_key: 'site-key',
              default_transformations: [
                [
                  {
                    width: 400,
                    crop: 'fill',
                  },
                ],
              ],
            },
          },
        },
      });

      const fieldConfig = /** @type {any} */ ({
        media_library: {
          name: 'cloudinary',
          config: {
            cloud_name: 'field-cloud',
            use_transformations: false,
          },
        },
      });

      const merged = getMergedLibraryOptions(fieldConfig);

      // Field config should override site config for cloud_name
      expect(merged.config?.cloud_name).toBe('field-cloud');
      expect(merged.config?.use_transformations).toBe(false);
    });

    it('should inherit the site-level credentials in a field-level `media_libraries` option', () => {
      const fieldConfig = /** @type {any} */ ({
        widget: 'image',
        media_libraries: { cloudinary: { config: { multiple: true } } },
      });

      expect(getMergedLibraryOptions(fieldConfig)).toEqual({
        config: { cloud_name: mockCloudName, api_key: mockApiKey, multiple: true },
      });
    });

    it('should return empty options when the field disables Cloudinary', () => {
      const fieldConfig = /** @type {any} */ ({
        widget: 'image',
        media_libraries: { cloudinary: false },
      });

      expect(getMergedLibraryOptions(fieldConfig)).toEqual({ config: {} });
    });

    it('should handle undefined site config', () => {
      cmsConfig.current = /** @type {any} */ ({});

      const merged = getMergedLibraryOptions(/** @type {any} */ ({}));

      expect(merged.config).toEqual({});
    });

    it('should use site config when field config is undefined', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: 'site-cloud',
              api_key: 'site-key',
            },
          },
        },
      });

      const merged = getMergedLibraryOptions(undefined);

      expect(merged.config?.cloud_name).toBe('site-cloud');
      expect(merged.config?.api_key).toBe('site-key');
    });

    it('should merge top-level properties with site options taking precedence then field options', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            label: 'Site Label',
            config: {
              cloud_name: 'site-cloud',
            },
          },
        },
      });

      const fieldConfig = /** @type {any} */ ({});
      const merged = getMergedLibraryOptions(fieldConfig);

      expect(merged.config?.cloud_name).toBe('site-cloud');
    });

    it('should deeply merge config objects', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: 'site-cloud',
              api_key: 'site-key',
              transform_a: 'site-value',
            },
          },
        },
      });

      const merged = getMergedLibraryOptions(/** @type {any} */ ({}));

      expect(merged.config?.cloud_name).toBe('site-cloud');
      expect(merged.config?.api_key).toBe('site-key');
      expect(merged.config?.transform_a).toBe('site-value');
    });

    it('should cache results for identical field configs', async () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: 'site-cloud',
              api_key: 'site-key',
            },
          },
        },
      });

      const fieldConfig = /** @type {any} */ ({ type: 'image', options: { width: 400 } });
      const result1 = getMergedLibraryOptions(fieldConfig);
      const result2 = getMergedLibraryOptions(fieldConfig);

      // Both results should be identical (same reference due to cache)
      expect(result1).toBe(result2);
      expect(result1.config?.cloud_name).toBe('site-cloud');
    });

    it('should use "global" cache key for undefined field config', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: 'site-cloud',
              api_key: 'site-key',
            },
          },
        },
      });

      const result1 = getMergedLibraryOptions(undefined);
      const result2 = getMergedLibraryOptions(undefined);

      // Both results should be the same cached instance
      expect(result1).toBe(result2);
    });

    it('should create separate cache entries for different field configs', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: 'site-cloud',
              api_key: 'site-key',
            },
          },
        },
      });

      const fieldConfig1 = /** @type {any} */ ({ type: 'image', options: { width: 400 } });
      const fieldConfig2 = /** @type {any} */ ({ type: 'video', options: { width: 800 } });
      const result1 = getMergedLibraryOptions(fieldConfig1);
      const result2 = getMergedLibraryOptions(fieldConfig2);

      // Results should be different instances (different cache keys)
      expect(result1).not.toBe(result2);
      expect(result1.config?.cloud_name).toBe('site-cloud');
      expect(result2.config?.cloud_name).toBe('site-cloud');
    });

    it('should cache based on JSON stringified field config', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: 'site-cloud',
              api_key: 'site-key',
            },
          },
        },
      });

      // Two different objects with same properties should use same cache
      const fieldConfig1 = /** @type {any} */ ({ type: 'image', width: 400 });
      const fieldConfig2 = /** @type {any} */ ({ type: 'image', width: 400 });
      const result1 = getMergedLibraryOptions(fieldConfig1);
      const result2 = getMergedLibraryOptions(fieldConfig2);

      // Should use same cache entry
      expect(result1).toBe(result2);
    });
  });

  describe('isAssetURL', () => {
    it('should match the product environment on the Cloudinary CDN', () => {
      const { cloudName } = getCloudConfig();

      expect(cloudinaryService).toMatchObject({ isAssetURL });
      expect(isAssetURL(`https://res.cloudinary.com/${cloudName}/image/upload/a.jpg`)).toBe(true);
      expect(isAssetURL('https://res.cloudinary.com/other/image/upload/a.jpg')).toBe(false);
    });

    it('should be false when the service is not configured', () => {
      cmsConfig.current = /** @type {any} */ ({});
      expect(isAssetURL('https://res.cloudinary.com/demo/image/upload/a.jpg')).toBe(false);
    });
  });

  describe('parseMessage', () => {
    /**
     * Create a message event.
     * @param {any} data Message data.
     * @param {string} [origin] Origin.
     * @returns {MessageEvent} Event.
     */
    const createEvent = (data, origin = FRAME_ORIGIN) =>
      /** @type {MessageEvent} */ ({ data, origin });

    it('should parse a JSON message from the console', () => {
      expect(parseMessage(createEvent('{"type":"consoleLoaded"}'))).toEqual({
        type: 'consoleLoaded',
      });
    });

    it('should accept an object message from the console', () => {
      expect(parseMessage(createEvent({ type: 'consoleLoaded' }))).toEqual({
        type: 'consoleLoaded',
      });
    });

    it('should ignore a message from elsewhere', () => {
      expect(
        parseMessage(createEvent('{"type":"consoleLoaded"}', 'https://evil.example')),
      ).toBeUndefined();
    });

    it('should ignore a message in an unknown format', () => {
      expect(parseMessage(createEvent('not json'))).toBeUndefined();
      expect(parseMessage(createEvent(42))).toBeUndefined();
      expect(parseMessage(createEvent('"text"'))).toBeUndefined();
    });
  });

  describe('isEnabled', () => {
    it('should return true when cloud name and API key are configured', () => {
      expect(isEnabled()).toBe(true);
    });

    it('should return false when config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(isEnabled()).toBe(false);
    });

    it('should return false when cloud name is missing', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              api_key: mockApiKey,
            },
          },
        },
      });

      expect(isEnabled()).toBe(false);
    });

    it('should return false when API key is missing', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_libraries: {
          cloudinary: {
            config: {
              cloud_name: mockCloudName,
            },
          },
        },
      });

      expect(isEnabled()).toBe(false);
    });

    it('should return true when field-level config is present', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(
        isEnabled(
          /** @type {any} */ ({
            widget: 'image',
            media_libraries: {
              cloudinary: {
                config: {
                  cloud_name: mockCloudName,
                  api_key: mockApiKey,
                },
              },
            },
          }),
        ),
      ).toBe(true);
    });

    it('should inherit the site-level credentials when the field-level config has none', () => {
      expect(
        isEnabled(
          /** @type {any} */ ({
            widget: 'image',
            media_libraries: { cloudinary: { config: { default_transformations: [] } } },
          }),
        ),
      ).toBe(true);
    });

    it('should inherit the site-level credentials in a legacy field-level option', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_library: {
          name: 'cloudinary',
          config: { cloud_name: mockCloudName, api_key: mockApiKey },
        },
      });

      expect(
        isEnabled(
          /** @type {any} */ ({ widget: 'image', media_library: { config: { multiple: true } } }),
        ),
      ).toBe(true);
    });

    it('should return false when the field disables Cloudinary', () => {
      expect(
        isEnabled(/** @type {any} */ ({ widget: 'image', media_libraries: { cloudinary: false } })),
      ).toBe(false);
    });

    it('should return false when field-level config has missing credentials', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(
        isEnabled(
          /** @type {any} */ ({
            widget: 'image',
            media_libraries: {
              cloudinary: {
                config: {},
              },
            },
          }),
        ),
      ).toBe(false);
    });
  });
});
