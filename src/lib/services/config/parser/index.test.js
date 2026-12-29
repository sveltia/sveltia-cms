import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createCollectors } from '$lib/test/config-parser';

import { parseCmsConfig } from '.';

// Mock @sveltia/i18n
const mockI18nStrings = vi.hoisted(() => ({
  'config.error.missing_backend': 'Missing backend configuration',
  'config.error.missing_backend_name': 'Backend name is required',
  'config.error.unsupported_backend': 'Unsupported backend: {name}',
  'config.error.unsupported_known_backend': 'Unsupported backend: {name}',
  'config.error.unsupported_custom_backend': 'Unsupported backend: {name}',
  'config.error.unsupported_backend_suggestion': 'Please check the supported backends.',
  'config.error.missing_repository': 'Missing repository',
  'config.error.invalid_repository': 'Invalid repository format',
  'config.error.no_collection': 'No collection found',
  'config.error.missing_media_folder': 'Missing media_folder',
  'config.error.invalid_sanitize_replacement': 'Unsafe replacement: {replacement}',
  'config.error.invalid_url_option': 'Invalid URL in {option}: {url}',
  'config.error.i18n_invalid_default_locale': 'Unknown default locale: {locale}',
  'config.warning.unsupported_ui_locale': 'Unsupported UI locale: {locale}',
  'config.error_locator.collection': 'Collection: {collection}',
  'config.error_locator.file': 'File: {file}',
  'config.error_locator.field': 'Field: {field}',
  'config.error_locator.component': 'Component: {component}',
  'config.error.invalid_inline_component_fields': 'Invalid inline fields',
  'config.error.ai_provider_missing_name': 'Missing AI provider name',
}));

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({
    strings: mockI18nStrings,
    locale: 'en-US',
    exports: {
      negotiateLocale: /** @type {any} */ (await vi.importActual('@sveltia/i18n')).negotiateLocale,
    },
  }),
);

const mockIsObject = vi.hoisted(() => vi.fn());

vi.mock('@sveltia/utils/object', () => ({
  isObject: mockIsObject,
}));

vi.mock('$lib/services/contents/i18n', () => ({
  getListFormatter: vi.fn(() => ({
    /**
     * Format array.
     * @param {string[]} arr Array to format.
     * @returns {string} Formatted string.
     */
    format: (arr) => arr.join(', '),
  })),
}));

vi.mock('$lib/services/backends', () => ({
  validBackendNames: ['github', 'gitlab', 'gitea', 'local'],
  unsupportedBackends: {
    azure: { label: 'Azure DevOps' },
    bitbucket: { label: 'Bitbucket' },
    'git-gateway': { label: 'Git Gateway' },
  },
}));

vi.mock('$lib/services/backends/git/services', () => ({
  gitBackendServices: {
    github: { name: 'github' },
    gitlab: { name: 'gitlab' },
    gitea: { name: 'gitea' },
  },
}));

const mockWarnDeprecation = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/config/deprecations', () => ({
  warnDeprecation: mockWarnDeprecation,
}));

const mockParseFields = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/config/parser/fields', () => ({
  parseFields: mockParseFields,
}));

const mockCustomComponentRegistry = vi.hoisted(() => new Map());

vi.mock('$lib/services/api/registries', () => ({
  customComponentRegistry: mockCustomComponentRegistry,
}));

vi.mock('$lib/services/integrations/media-libraries/cloud', () => ({
  CLOUD_MEDIA_LIBRARY_NAMES: [],
}));

describe('Config Parser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCustomComponentRegistry.clear();
    mockParseFields.mockReset();

    mockIsObject.mockImplementation(
      /**
       * Is object check.
       * @param {any} val Value.
       * @returns {boolean} Result.
       */
      (val) => val !== null && typeof val === 'object',
    );
  });

  describe('parseCmsConfig', () => {
    it('should only check the sign-in options of a partial config', () => {
      const collectors = createCollectors();

      parseCmsConfig(
        /** @type {any} */ ({
          backend: { name: 'github', repo: 'owner/repo' },
          site_url: 'example.com',
          locale: 'fr',
        }),
        collectors,
        { partial: true },
      );

      // No missing collections or media folder
      expect([...collectors.errors]).toEqual(['Invalid URL in site_url: example.com']);
      expect(collectors.warnings.size).toBe(0);
    });

    it('should check the backend of a partial config', () => {
      const collectors = createCollectors();

      parseCmsConfig(/** @type {any} */ ({ backend: { name: 'github' } }), collectors, {
        partial: true,
      });

      expect([...collectors.errors]).toEqual(['Missing repository']);
    });

    it('should parse a minimal valid config', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      parseCmsConfig(config, collectors);

      expect(collectors.errors.size).toBe(0);
    });

    it.each([
      ['th', ['Unsupported UI locale: th']],
      ['fa', []],
      ['zh_Hans', []],
      ['', []],
      [undefined, []],
    ])('should check the `locale` option %o', (locale, warnings) => {
      const collectors = createCollectors();

      parseCmsConfig(
        /** @type {any} */ ({
          backend: { name: 'github', repo: 'owner/repo' },
          media_folder: '/media',
          locale,
          collections: [
            {
              name: 'posts',
              label: 'Posts',
              folder: 'content/posts',
              fields: [{ name: 'title', widget: 'string' }],
            },
          ],
        }),
        collectors,
      );

      expect([...collectors.errors]).toEqual([]);
      expect([...collectors.warnings]).toEqual(warnings);
    });

    it('should collect errors for an unsafe slug replacement', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
        slug: { sanitize_replacement: '/' },
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      parseCmsConfig(config, collectors);

      expect([...collectors.errors]).toEqual(['Unsafe replacement: /']);
    });

    it('should collect errors for a site URL that is not a URL', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
        site_url: 'example.com',
        display_url: '/admin',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      parseCmsConfig(config, collectors);

      // A relative `display_url` opens fine in a new tab, so only `site_url` is checked
      expect([...collectors.errors]).toEqual(['Invalid URL in site_url: example.com']);

      // A host with a port parses as a URL with the host as its scheme, which isn’t one either
      const moreCollectors = createCollectors();

      parseCmsConfig({ ...config, site_url: 'localhost:4321' }, moreCollectors);

      expect([...moreCollectors.errors]).toEqual(['Invalid URL in site_url: localhost:4321']);
    });

    it('should warn about the deprecated `logo_url` option', () => {
      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      parseCmsConfig(config, createCollectors());
      expect(mockWarnDeprecation).not.toHaveBeenCalledWith('logo_url');

      parseCmsConfig({ ...config, logo_url: '/logo.svg' }, createCollectors());
      expect(mockWarnDeprecation).toHaveBeenCalledWith('logo_url');
    });

    it('should accept site URLs that are URLs, or empty', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
        site_url: 'https://example.com',
        display_url: ' ',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      parseCmsConfig(config, collectors);

      expect(collectors.errors.size).toBe(0);
    });

    it('should collect errors for a default locale that is not listed', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
        i18n: { locales: ['en', 'fr'], default_locale: 'de' },
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            i18n: true,
            fields: [{ name: 'title', widget: 'string', i18n: true }],
          },
        ],
      };

      parseCmsConfig(config, collectors);

      expect([...collectors.errors]).toEqual(['Unknown default locale: de']);
    });

    it('should parse fields for registered custom editor components', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      const customFields = [{ name: 'caption', widget: 'string' }];

      mockCustomComponentRegistry.set('custom-component', { fields: customFields });

      parseCmsConfig(config, collectors);

      expect(mockParseFields).toHaveBeenCalledWith(
        customFields,
        { cmsConfig: config, componentName: 'custom-component' },
        collectors,
      );
    });

    it('should not parse fields for a pattern-based inline component', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'user/repo' },
        media_folder: '/media',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      mockCustomComponentRegistry.set('wikilink', {
        type: 'inline',
        pattern: /\[\[(.+?)\]\]/,
        // eslint-disable-next-line jsdoc/require-jsdoc
        toInline: () => '',
      });

      parseCmsConfig(config, collectors);

      expect(
        mockParseFields.mock.calls.filter(([, context]) => context?.componentName === 'wikilink'),
      ).toEqual([]);
      expect([...collectors.errors]).toEqual([]);
    });

    it('should check the options of custom editor components', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'user/repo' },
        media_folder: '/media',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      mockCustomComponentRegistry.set('inline-component', {
        mode: 'inline',
        fields: [{ name: 'body', widget: 'text' }],
      });

      parseCmsConfig(config, collectors);

      expect([...collectors.errors]).toEqual([
        'Component: inline-component: Invalid inline fields',
      ]);
    });

    it('should collect errors for missing backend', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      };

      parseCmsConfig(config, collectors);

      expect(collectors.errors.size).toBeGreaterThan(0);
    });

    it('should collect errors in the AI providers', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        ai_providers: [{ vendor: 'customendpoint', models: [{ id: 'llama' }] }],
      };

      parseCmsConfig(config, collectors);

      expect([...collectors.errors]).toEqual(['Missing AI provider name']);
    });

    it('should collect errors for no collections', () => {
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        backend: { name: 'github', repo: 'owner/repo' },
        media_folder: '/media',
      };

      parseCmsConfig(config, collectors);

      const errorArray = Array.from(collectors.errors);

      expect(errorArray.some((e) => e.includes('No collection'))).toBe(true);
    });
  });
});
