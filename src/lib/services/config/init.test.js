import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { offline } from '$lib/services/app/connectivity';
import {
  cmsConfig,
  cmsConfigErrors,
  cmsConfigUnreachable,
  cmsConfigVersion,
} from '$lib/services/config';
import { NetworkError } from '$lib/services/utils/networking';

// Mock external dependencies
vi.mock('@sveltia/utils/crypto', () => ({
  getHash: vi.fn().mockResolvedValue('mock-hash'),
}));

vi.mock('$lib/services/config/loader', () => ({
  fetchCmsConfig: vi.fn(),
}));

vi.mock('$lib/services/config/pending', () => ({
  getPendingConfig: vi.fn().mockResolvedValue(undefined),
  dropFailedPendingConfig: vi.fn(),
}));

vi.mock('$lib/services/config/deprecations', () => ({
  warnDeprecation: vi.fn(),
}));

vi.mock('$lib/services/config/schema', () => ({
  getConfigSchemas: vi.fn().mockReturnValue(undefined),
  validateConfigSchema: vi.fn(),
}));

vi.mock('$lib/services/config/folders/assets', () => ({
  getAllAssetFolders: vi.fn().mockReturnValue([]),
}));

vi.mock('$lib/services/config/folders/entries', () => ({
  getAllEntryFolders: vi.fn().mockReturnValue([]),
}));

vi.mock('$lib/services/config/parser/root-dir', () => ({
  checkRootDirPaths: vi.fn(),
}));

vi.mock('$lib/services/assets/folders', () => ({
  allAssetFolders: { current: [] },
  selectedAssetFolder: { current: undefined },
}));

vi.mock('$lib/services/contents', () => ({
  allEntryFolders: { current: [] },
}));

vi.mock('$lib/services/user/prefs.svelte', () => ({
  prefs: { devModeEnabled: false },
}));

vi.mock('$lib/services/backends', () => ({
  initBackend: vi.fn(),
  validBackendNames: ['git-gateway', 'github', 'gitlab', 'gitea'],
}));

vi.mock('$lib/services/backends/git/services', () => ({
  gitBackendServices: {
    github: {},
    gitlab: {},
    gitea: {},
  },
}));

vi.mock('$lib/services/common/slug/transliterate', () => ({
  loadTransliterator: vi.fn().mockResolvedValue(undefined),
}));

// Mock i18n
vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ locale: 'en' }),
);

describe('config/init', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cmsConfig.current = undefined;
    cmsConfigErrors.current = [];
    cmsConfigVersion.current = '0';
  });

  describe('initCmsConfig', () => {
    /** @type {any} */
    let fetchcmsConfigMock;
    /** @type {any} */
    let getHashMock;
    /** @type {any} */
    let originalIsSecureContext;
    /** @type {any} */
    let originalLocation;

    beforeEach(async () => {
      const { fetchCmsConfig } = await import('$lib/services/config/loader');
      const { getHash } = await import('@sveltia/utils/crypto');

      fetchcmsConfigMock = vi.mocked(fetchCmsConfig);
      getHashMock = vi.mocked(getHash);

      // Mock window if not defined
      // @ts-ignore - window may not be defined in Node test environment
      if (typeof window === 'undefined') {
        global.window = /** @type {any} */ ({
          isSecureContext: true,
          location: { origin: 'http://localhost:3000' },
        });
        originalIsSecureContext = true;
        originalLocation = global.window.location;
      } else {
        // @ts-ignore - window may not be defined in Node test environment
        originalIsSecureContext = window.isSecureContext;
        // @ts-ignore - window may not be defined in Node test environment
        originalLocation = window.location;
        // @ts-ignore - window may not be defined in Node test environment
        Object.defineProperty(window, 'isSecureContext', { value: true, writable: true });
      }
    });

    afterEach(() => {
      // @ts-ignore - window may not be defined in Node test environment
      if (typeof window !== 'undefined') {
        // @ts-ignore - window may not be defined in Node test environment
        Object.defineProperty(window, 'isSecureContext', {
          value: originalIsSecureContext,
          writable: true,
        });

        if (originalLocation) {
          // @ts-ignore - window may not be defined in Node test environment
          Object.defineProperty(window, 'location', {
            value: originalLocation,
            writable: true,
          });
        }
      }
    });

    it('should throw error when not in secure context', async () => {
      const { initCmsConfig } = await import('./init');

      if (typeof window !== 'undefined') {
        Object.defineProperty(window, 'isSecureContext', { value: false, writable: true });
      } else {
        global.window.isSecureContext = false;
      }

      await initCmsConfig();

      const errors = cmsConfigErrors.current;

      expect(errors).toBeDefined();
      expect(errors).toContain('config.error.no_secure_context');
    });

    it('should say the config is unreachable while offline, and load it again', async () => {
      const { initCmsConfig, retryCmsConfig } = await import('./init');
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

      const manualConfig = /** @type {any} */ ({
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [{ name: 'posts', folder: 'posts', fields: [{ name: 'title' }] }],
      });

      const error = new Error('Not retrieved', { cause: new NetworkError('No answer') });

      // It’s an error as usual while online, e.g. a missing CORS header
      fetchcmsConfigMock.mockRejectedValueOnce(error);
      await initCmsConfig(manualConfig);
      expect(cmsConfigUnreachable.current).toBe(false);
      expect(cmsConfigErrors.current).toEqual(['Not retrieved']);

      offline.current = true;

      // So is another error while offline
      fetchcmsConfigMock.mockRejectedValueOnce(new Error('Parse error'));
      await initCmsConfig(manualConfig);
      expect(cmsConfigUnreachable.current).toBe(false);
      expect(cmsConfigErrors.current).toEqual(['Parse error']);

      fetchcmsConfigMock.mockRejectedValueOnce(error);
      await initCmsConfig(manualConfig);
      expect(cmsConfigUnreachable.current).toBe(true);
      expect(cmsConfigErrors.current).toEqual([]);

      offline.current = false;
      fetchcmsConfigMock.mockResolvedValue({});
      await retryCmsConfig();
      // The configuration given with `CMS.init()` is used again
      expect(cmsConfig.current?.backend.name).toBe('github');
      expect(cmsConfigUnreachable.current).toBe(false);
      consoleError.mockRestore();
    });

    it('should load config from file when no manual config provided', async () => {
      const { initCmsConfig } = await import('./init');

      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);
      getHashMock.mockResolvedValue('test-hash');

      await initCmsConfig();

      expect(fetchcmsConfigMock).toHaveBeenCalledWith();

      const config = /** @type {any} */ (cmsConfig.current);

      expect(config).toBeDefined();
      expect(config?.backend.name).toBe('github');
    });

    it('should use a change saved with the config editor until it’s deployed', async () => {
      const { initCmsConfig } = await import('./init');
      const { getPendingConfig } = await import('$lib/services/config/pending');
      const { addConfigFileSource, configSource } = await import('$lib/services/config/source');

      const servedConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [{ name: 'posts', folder: 'posts', fields: [{ name: 'title' }] }],
      };

      const source = { url: 'https://example.com/admin/config.yml', type: 'application/yaml' };

      fetchcmsConfigMock.mockImplementation(async () => {
        addConfigFileSource({ ...source, text: 'served' });

        return servedConfig;
      });
      vi.mocked(getPendingConfig).mockResolvedValueOnce({ ...servedConfig, app_title: 'Saved' });

      await initCmsConfig();

      expect(configSource.manual).toBe(false);
      expect(getPendingConfig).toHaveBeenCalledWith({ ...source, text: 'served' }, servedConfig);
      expect(/** @type {any} */ (cmsConfig.current)?.app_title).toBe('Saved');
    });

    it('should fall back to the served config when the saved one has errors', async () => {
      const { initCmsConfig } = await import('./init');

      const { dropFailedPendingConfig, getPendingConfig } =
        await import('$lib/services/config/pending');

      const servedConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [{ name: 'posts', folder: 'posts', fields: [{ name: 'title' }] }],
      };

      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      fetchcmsConfigMock.mockResolvedValue(servedConfig);
      // No collections
      vi.mocked(getPendingConfig).mockResolvedValueOnce({ ...servedConfig, collections: [] });

      await initCmsConfig();

      expect(dropFailedPendingConfig).toHaveBeenCalledOnce();
      expect(cmsConfigErrors.current).toEqual([]);
      expect(/** @type {any} */ (cmsConfig.current)?.collections).toHaveLength(1);
      consoleError.mockRestore();
    });

    it('should keep the saved config when it fails for another reason', async () => {
      const { initCmsConfig } = await import('./init');

      const { dropFailedPendingConfig, getPendingConfig } =
        await import('$lib/services/config/pending');

      const { loadTransliterator } = await import('$lib/services/common/slug/transliterate');

      const servedConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [{ name: 'posts', folder: 'posts', fields: [{ name: 'title' }] }],
      };

      vi.mocked(dropFailedPendingConfig).mockClear();
      fetchcmsConfigMock.mockResolvedValue(servedConfig);
      vi.mocked(getPendingConfig).mockResolvedValueOnce({
        ...servedConfig,
        slug: { clean_accents: true },
      });
      vi.mocked(loadTransliterator).mockRejectedValueOnce(new Error('Offline'));

      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await initCmsConfig();

      expect(dropFailedPendingConfig).not.toHaveBeenCalled();
      expect(cmsConfigErrors.current.length).toBeGreaterThan(0);
      consoleError.mockRestore();
    });

    it('should report the errors of the served config as usual', async () => {
      const { initCmsConfig } = await import('./init');
      const { dropFailedPendingConfig } = await import('$lib/services/config/pending');

      vi.mocked(dropFailedPendingConfig).mockClear();
      fetchcmsConfigMock.mockResolvedValue({ backend: { name: 'github', repo: 'owner/repo' } });

      await initCmsConfig();

      expect(cmsConfigErrors.current.length).toBeGreaterThan(0);
      expect(dropFailedPendingConfig).not.toHaveBeenCalled();
    });

    it('should record a manual config, which no change saved with the editor replaces', async () => {
      const { initCmsConfig } = await import('./init');
      const { getPendingConfig } = await import('$lib/services/config/pending');
      const { configSource } = await import('$lib/services/config/source');

      vi.mocked(getPendingConfig).mockClear();

      await initCmsConfig(
        /** @type {any} */ ({
          backend: { name: 'github', repo: 'owner/repo' },
          media_folder: 'uploads',
          collections: [{ name: 'posts', folder: 'posts', fields: [{ name: 'title' }] }],
          load_config_file: false,
        }),
      );

      expect(configSource.manual).toBe(true);
      expect(getPendingConfig).not.toHaveBeenCalled();
    });

    it('should use manual config when provided and load_config_file is false', async () => {
      const { initCmsConfig } = await import('./init');

      /** @type {any} */
      const manualConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        load_config_file: false,
      };

      await initCmsConfig(manualConfig);

      expect(fetchcmsConfigMock).not.toHaveBeenCalled();

      const config = /** @type {any} */ (cmsConfig.current);

      expect(config).toBeDefined();
      expect(config?.backend.name).toBe('github');
    });

    it('should merge manual config with file config when load_config_file is not false', async () => {
      const { initCmsConfig } = await import('./init');

      const fileConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      /** @type {any} */
      const manualConfig = {
        backend: { name: 'github', repo: 'different/repo' },
        site_url: 'https://example.com',
      };

      fetchcmsConfigMock.mockResolvedValue(fileConfig);

      await initCmsConfig(manualConfig);

      expect(fetchcmsConfigMock).toHaveBeenCalledWith({ manualInit: true });

      const config = /** @type {any} */ (cmsConfig.current);

      expect(config).toBeDefined();
      expect(config?.backend.repo).toBe('different/repo');
      expect(config?._siteURL).toBe('https://example.com');
    });

    it('should append manual config arrays to file config arrays like Decap CMS', async () => {
      const { initCmsConfig } = await import('./init');

      const fileConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      /** @type {any} */
      const manualConfig = {
        collections: [
          {
            name: 'pages',
            label: 'Pages',
            folder: 'pages',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      fetchcmsConfigMock.mockResolvedValue(fileConfig);

      await initCmsConfig(manualConfig);

      const config = /** @type {any} */ (cmsConfig.current);

      expect(config?.collections.map((/** @type {any} */ c) => c.name)).toEqual(['posts', 'pages']);
    });

    it('should normalize the template tags without changing the raw config', async () => {
      const { initCmsConfig } = await import('./init');
      const { rawCmsConfig } = await import('$lib/services/config');
      const { validateConfigSchema } = await import('$lib/services/config/schema');

      fetchcmsConfigMock.mockResolvedValue({
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            folder: 'posts',
            slug: '{{ year }}-{{ title|lower }}',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      });

      await initCmsConfig();

      const { config } = /** @type {any} */ (vi.mocked(validateConfigSchema).mock.calls[0][0]);

      expect(config.collections[0].slug).toBe('{{year}}-{{title | lower}}');
      expect(/** @type {any} */ (cmsConfig.current)?.collections[0].slug).toBe(
        '{{year}}-{{title | lower}}',
      );
      expect(/** @type {any} */ (rawCmsConfig).collections[0].slug).toBe(
        '{{ year }}-{{ title|lower }}',
      );
    });

    it('should not let the file config set the prototype of the merged config', async () => {
      const { initCmsConfig } = await import('./init');
      const { validateConfigSchema } = await import('$lib/services/config/schema');

      // `JSON.parse()` creates own `__proto__` keys, unlike an object literal
      const fileConfig = JSON.parse(
        '{"__proto__":{"polluted":true},"backend":{"__proto__":{"x":1},"name":"github"}}',
      );

      fetchcmsConfigMock.mockResolvedValue(fileConfig);

      await initCmsConfig(/** @type {any} */ ({ media_folder: 'uploads' }));

      const { config } = /** @type {any} */ (vi.mocked(validateConfigSchema).mock.calls[0][0]);

      expect(Object.getPrototypeOf(config)).toBe(Object.prototype);
      expect(Object.getPrototypeOf(config.backend)).toBe(Object.prototype);
      expect(config.polluted).toBeUndefined();
      expect(config.backend.x).toBeUndefined();
      expect(config).toEqual({ backend: { name: 'github' }, media_folder: 'uploads' });
    });

    it('should throw error when manual config is not an object', async () => {
      const { initCmsConfig } = await import('./init');

      await initCmsConfig(/** @type {any} */ ('not-an-object'));

      const errors = cmsConfigErrors.current;

      expect(errors).toBeDefined();
      expect(errors).toContain('config.error.parse_failed');
    });

    it('should call fetchCmsConfig with manualInit option when merging with explicit load_config_file true', async () => {
      const { initCmsConfig } = await import('./init');

      const fileConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      /** @type {any} */
      const manualConfig = {
        backend: { name: 'github', repo: 'different/repo' },
        load_config_file: true,
      };

      fetchcmsConfigMock.mockResolvedValue(fileConfig);

      await initCmsConfig(manualConfig);

      expect(fetchcmsConfigMock).toHaveBeenCalledWith({ manualInit: true });

      const config = /** @type {any} */ (cmsConfig.current);

      expect(config).toBeDefined();
      expect(config?.backend.repo).toBe('different/repo');
    });

    it('should set _siteURL from site_url config', async () => {
      const { initCmsConfig } = await import('./init');

      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        site_url: '  https://example.com  ',
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);

      await initCmsConfig();

      const config = /** @type {any} */ (cmsConfig.current);

      expect(config?._siteURL).toBe('https://example.com');
      expect(config?._baseURL).toBe('https://example.com');
    });

    it('should use DEV_SITE_URL in development when site_url is not provided', async () => {
      const { initCmsConfig } = await import('./init');

      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);

      await initCmsConfig();

      const config = /** @type {any} */ (cmsConfig.current);

      // In test environment, DEV should be true
      expect(config?._siteURL).toBeDefined();
    });

    it('should reject a site_url that is not a URL', async () => {
      const { initCmsConfig } = await import('./init');

      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        site_url: 'not-a-valid-url',
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);

      await initCmsConfig();

      // The parser rejects the URL, so the configuration is not loaded
      expect(cmsConfig.current).toBeUndefined();
      expect(cmsConfigErrors.current).toHaveLength(1);
    });

    it('should handle root collection folder variants', async () => {
      const { initCmsConfig } = await import('./init');

      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: '.',
            fields: [{ name: 'title', widget: 'string' }],
          },
          {
            name: 'pages',
            label: 'Pages',
            folder: '/',
            fields: [{ name: 'title', widget: 'string' }],
          },
          {
            name: 'docs',
            label: 'Docs',
            folder: 'docs',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);

      await initCmsConfig();

      const config = /** @type {any} */ (cmsConfig.current);

      expect(config?.collections?.[0].folder).toBe('');
      expect(config?.collections?.[1].folder).toBe('');
      expect(config?.collections?.[2].folder).toBe('docs');
    });

    it('should remove a leading `./` from a collection folder', async () => {
      const { initCmsConfig } = await import('./init');

      fetchcmsConfigMock.mockResolvedValue({
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          ...['./', './content/posts', '.hidden'].map((folder, index) => ({
            name: `posts${index}`,
            folder,
            fields: [{ name: 'title', widget: 'string' }],
          })),
          {
            name: 'settings',
            files: [
              { name: 'site', file: 'site.yml', fields: [{ name: 'title', widget: 'string' }] },
            ],
          },
        ],
      });

      await initCmsConfig();

      expect(
        /** @type {any} */ (cmsConfig.current)?.collections?.map(
          (/** @type {any} */ { folder }) => folder,
        ),
      ).toEqual(['', 'content/posts', '.hidden', undefined]);
    });

    it('should refuse a config with a path outside the root directory', async () => {
      const { initCmsConfig } = await import('./init');
      const { checkRootDirPaths } = await import('$lib/services/config/parser/root-dir');

      vi.mocked(checkRootDirPaths).mockImplementationOnce(({ collectors }) => {
        collectors.errors.add('Path outside the root directory');
      });
      fetchcmsConfigMock.mockResolvedValue({
        backend: { name: 'github', repo: 'owner/repo', root_dir: 'apps/blog' },
        media_folder: '../shared/images',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      });

      await initCmsConfig();

      expect(checkRootDirPaths).toHaveBeenCalledWith(
        expect.objectContaining({ entryFolders: [], assetFolders: [] }),
      );
      expect(cmsConfig.current).toBeUndefined();
      expect(cmsConfigErrors.current).toEqual(['Path outside the root directory']);
    });

    it('should set cmsConfigVersion with hash of config', async () => {
      const { initCmsConfig } = await import('./init');

      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);
      getHashMock.mockResolvedValue('config-hash-123');

      await initCmsConfig();

      expect(cmsConfigVersion.current).toBe('config-hash-123');
      // The configuration is serialized as JSON
      expect(JSON.parse(getHashMock.mock.lastCall?.[0])).toMatchObject(mockConfig);
    });

    it('should hash a configuration holding a big integer', async () => {
      const { initCmsConfig } = await import('./init');

      fetchcmsConfigMock.mockResolvedValue({
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            folder: 'posts',
            fields: [{ name: 'count', widget: 'number', default: 9007199254740993n }],
          },
        ],
      });

      await initCmsConfig();

      expect(getHashMock.mock.lastCall?.[0]).toContain('"default":"9007199254740993"');
    });

    it('should handle validation errors', async () => {
      const { initCmsConfig } = await import('./init');

      const invalidConfig = {
        // Missing required fields
        backend: { name: 'github' },
      };

      fetchcmsConfigMock.mockResolvedValue(invalidConfig);

      await initCmsConfig();

      const errors = cmsConfigErrors.current;

      expect(errors).toBeDefined();
    });

    it('should handle unexpected errors with generic message', async () => {
      const { initCmsConfig } = await import('./init');

      fetchcmsConfigMock.mockRejectedValue(new TypeError('Network error'));

      await initCmsConfig();

      const errors = cmsConfigErrors.current;

      expect(errors).toBeDefined();
      expect(errors).toContain('config.error.unexpected');
    });

    it('should handle folder normalization for root folders', async () => {
      const { initCmsConfig } = await import('./init');

      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: '.',
            fields: [{ name: 'title', widget: 'string' }],
          },
          {
            name: 'pages',
            label: 'Pages',
            folder: '/',
            fields: [{ name: 'title', widget: 'string' }],
          },
          {
            name: 'drafts',
            label: 'Drafts',
            folder: 'drafts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);
      getHashMock.mockResolvedValue('test-hash');

      await initCmsConfig();

      const config = /** @type {any} */ (cmsConfig.current);

      expect(config?.collections?.[0]?.folder).toBe('');
      expect(config?.collections?.[1]?.folder).toBe('');
      expect(config?.collections?.[2]?.folder).toBe('drafts');
    });

    it('should log config to console in dev mode', async () => {
      const { initCmsConfig } = await import('./init');
      const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);
      getHashMock.mockResolvedValue('test-hash');

      const { prefs } = await import('$lib/services/user/prefs.svelte');

      prefs.devModeEnabled = true;

      await initCmsConfig();

      // Wait for subscription to trigger
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });

      // Check that console.info was called with config
      const calls = consoleSpy.mock.calls.filter(
        (c) => c[0] === 'cmsConfig' || c[0] === 'allEntryFolders',
      );

      expect(calls.length).toBeGreaterThan(0);

      prefs.devModeEnabled = false;
      consoleSpy.mockRestore();
    });

    it('should log console.warn when config has deprecated/unsupported options', async () => {
      const { initCmsConfig } = await import('./init');
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      // `local_backend` is an unsupported option that triggers a warning during parsing
      const mockConfig = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: 'uploads',
        local_backend: true,
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      fetchcmsConfigMock.mockResolvedValue(mockConfig);
      getHashMock.mockResolvedValue('test-hash');

      await initCmsConfig();

      expect(consoleSpy).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it.each([
      [true, 1],
      [false, 0],
    ])(
      'loads the transliterator when `clean_accents` is %s: %i times',
      async (cleanAccents, times) => {
        const { initCmsConfig } = await import('./init');
        const { loadTransliterator } = await import('$lib/services/common/slug/transliterate');

        fetchcmsConfigMock.mockResolvedValue({
          backend: { name: 'github', repo: 'owner/repo' },
          media_folder: 'uploads',
          slug: { clean_accents: cleanAccents },
          collections: [
            {
              name: 'posts',
              label: 'Posts',
              folder: 'posts',
              fields: [{ name: 'title', widget: 'string' }],
            },
          ],
        });

        await initCmsConfig();

        expect(cmsConfig.current).toBeDefined();
        expect(loadTransliterator).toHaveBeenCalledTimes(times);
      },
    );
    it('should only check the sign-in options of a config pointing to a private config file', async () => {
      const { initCmsConfig, getPublicRawConfig } = await import('./init');
      const { rawCmsConfig } = await import('$lib/services/config');

      const publicConfig = {
        backend: { name: 'github', repo: 'owner/repo', private_config: '.sveltia/config.yml' },
      };

      fetchcmsConfigMock.mockResolvedValue(publicConfig);

      await initCmsConfig();

      expect(cmsConfigErrors.current).toEqual([]);
      expect(cmsConfig.current?.backend.name).toBe('github');
      expect(cmsConfig.current?.collections).toBeUndefined();
      expect(getPublicRawConfig()).toBe(publicConfig);
      expect(rawCmsConfig).toEqual(publicConfig);
    });

    it('should still check the backend of a config pointing to a private config file', async () => {
      const { initCmsConfig } = await import('./init');

      fetchcmsConfigMock.mockResolvedValue({
        backend: { name: 'github', private_config: '.sveltia/config.yml' },
      });

      await initCmsConfig();

      expect(cmsConfig.current).toBeUndefined();
      expect(cmsConfigErrors.current).toEqual(['config.error.missing_repository']);
    });

    it('should only report an invalid private config file path', async () => {
      const { initCmsConfig } = await import('./init');

      fetchcmsConfigMock.mockResolvedValue({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms/config.txt' },
      });

      await initCmsConfig();

      expect(cmsConfig.current).toBeUndefined();
      expect(cmsConfigErrors.current).toEqual(['config.error.invalid_private_config']);
    });

    it('should forget the public config when loading fails', async () => {
      const { initCmsConfig, getPublicRawConfig } = await import('./init');

      fetchcmsConfigMock.mockResolvedValueOnce({
        backend: { name: 'github', repo: 'owner/repo', private_config: '.sveltia/config.yml' },
      });
      await initCmsConfig();
      fetchcmsConfigMock.mockRejectedValueOnce(new Error('Fetch failed'));
      await initCmsConfig();

      expect(getPublicRawConfig()).toBeUndefined();
      expect(cmsConfigErrors.current).toEqual(['Fetch failed']);
    });
  });

  describe('applyRawConfig', () => {
    it('should drop the collections and fields resolved from the config applied before', async () => {
      const { applyRawConfig } = await import('./init');
      const { collectionCacheMap } = await import('$lib/services/contents/collection');
      const { fieldConfigCacheMap } = await import('$lib/services/contents/entry/fields');
      const { optionCacheMap } = await import('$lib/services/contents/fields/relation/helpers');

      collectionCacheMap.set('posts', undefined);
      fieldConfigCacheMap.set('posts', undefined);
      optionCacheMap.set('posts', []);

      await applyRawConfig(
        { backend: { name: 'github', repo: 'owner/repo', private_config: 'config.yml' } },
        { partial: true },
      );

      expect(collectionCacheMap.size).toBe(0);
      expect(fieldConfigCacheMap.size).toBe(0);
      expect(optionCacheMap.size).toBe(0);
    });

    it('should replace the raw config applied before', async () => {
      const { applyRawConfig } = await import('./init');
      const { rawCmsConfig } = await import('$lib/services/config');
      const backend = { name: 'github', repo: 'owner/repo', private_config: 'config.yml' };

      await applyRawConfig({ backend, app_title: 'Old' }, { partial: true });
      await applyRawConfig({ backend }, { partial: true });

      expect(rawCmsConfig).toEqual({ backend });
      expect(cmsConfig.current?.app_title).toBeUndefined();
    });

    it('should check the whole config unless it is partial', async () => {
      const { applyRawConfig } = await import('./init');
      const { collectors } = await import('$lib/services/config');

      await expect(
        applyRawConfig({ backend: { name: 'github', repo: 'owner/repo' } }),
      ).rejects.toThrow('Errors found in configuration');
      expect([...collectors.errors]).toContain('config.error.no_collection');
    });
  });

  describe('getConfigErrors', () => {
    it('should return the collected errors, or the message of the exception', async () => {
      const { getConfigErrors } = await import('./init');
      const { collectors } = await import('$lib/services/config');
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      collectors.errors = new Set(['Collected']);
      expect(getConfigErrors(new Error('Thrown'))).toEqual(['Collected']);
      collectors.errors = new Set();
      expect(getConfigErrors(new Error('Thrown'))).toEqual(['Thrown']);
      expect(getConfigErrors(new TypeError('Thrown'))).toEqual(['config.error.unexpected']);
      expect(consoleErrorSpy).toHaveBeenCalledTimes(3);
      consoleErrorSpy.mockRestore();
    });
  });
});
