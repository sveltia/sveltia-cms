import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createCollectors } from '$lib/test/config-parser';

/**
 * @import { ConfigParserContext } from '$lib/types/private';
 */

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ locale: 'en-US' }),
);

const mockAddMessage = vi.fn();

vi.mock('$lib/services/config/parser/utils/validator', () => ({
  addMessage: mockAddMessage,
}));

/**
 * Parse the given configuration and return the reported message keys.
 * @param {Record<string, any>} config Site or field configuration.
 * @returns {Promise<{ strKeys: string[], calls: Record<string, any>[] }>} Reported messages.
 */
const parse = async (config) => {
  const { parseMediaLibraries } = await import('./media-libraries.js');
  /** @type {ConfigParserContext} */
  const context = { cmsConfig: /** @type {any} */ ({}) };
  const collectors = createCollectors();

  parseMediaLibraries({ config, context, collectors });

  const calls = mockAddMessage.mock.calls.map(([args]) => args);

  return { strKeys: calls.map(({ strKey }) => strKey), calls };
};

/**
 * Parse a `transformations` option defined under the `media_libraries.default` library.
 * @param {any} transformations File transformation option map.
 * @returns {Promise<{ strKeys: string[], calls: Record<string, any>[] }>} Reported messages.
 */
const parseTransformations = async (transformations) =>
  parse({ media_libraries: { default: { config: { transformations } } } });

describe('parseMediaLibraries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('option lookup', () => {
    it('should ignore a config without any media library options', async () => {
      const { strKeys } = await parse({ media_folder: 'static/media' });

      expect(strKeys).toEqual([]);
    });

    it('should ignore non-object media library options', async () => {
      const { strKeys } = await parse({ media_libraries: false, media_library: 'default' });

      expect(strKeys).toEqual([]);
    });

    it('should ignore a disabled or shorthand library option', async () => {
      const { strKeys } = await parse({ media_libraries: { default: false } });

      expect(strKeys).toEqual([]);
    });

    it('should ignore a library option without a `config` property', async () => {
      const { strKeys } = await parse({ media_libraries: { default: {} }, media_library: {} });

      expect(strKeys).toEqual([]);
    });

    it('should validate the shared `all` options', async () => {
      const { strKeys } = await parse({
        media_libraries: { all: { transformations: { tiff: {} } } },
      });

      expect(strKeys).toEqual(['invalid_transformation_key']);
    });

    it('should validate the legacy `media_library` options', async () => {
      const { strKeys } = await parse({
        media_library: { name: 'default', config: { transformations: { tiff: {} } } },
      });

      expect(strKeys).toEqual(['invalid_transformation_key']);
    });

    it('should validate the legacy `media_library` options without a name', async () => {
      const { strKeys } = await parse({
        media_library: { config: { transformations: { tiff: {} } } },
      });

      expect(strKeys).toEqual(['invalid_transformation_key']);
    });

    it('should skip the legacy `media_library` options for a cloud library', async () => {
      const { strKeys } = await parse({
        media_library: { name: 'cloudinary', config: { transformations: { tiff: {} } } },
      });

      expect(strKeys).toEqual([]);
    });

    it('should skip the options for a cloud library', async () => {
      const { strKeys } = await parse({
        media_libraries: { cloudinary: { config: { transformations: { tiff: {} } } } },
      });

      expect(strKeys).toEqual([]);
    });

    it('should validate the options defined in a field config', async () => {
      const { strKeys } = await parse({
        name: 'image',
        widget: 'image',
        media_libraries: { default: { config: { transformations: { tiff: {} } } } },
      });

      expect(strKeys).toEqual(['invalid_transformation_key']);
    });
  });

  describe('prefix template tags', () => {
    /**
     * Parse a site configuration and return the reported message keys.
     * @param {Record<string, any>} cmsConfig Site configuration.
     * @returns {Promise<any[]>} Calls.
     */
    const parseSite = async (cmsConfig) => {
      const { parseMediaLibraries } = await import('./media-libraries.js');
      const context = { cmsConfig: /** @type {any} */ (cmsConfig) };

      parseMediaLibraries({ config: cmsConfig, context, collectors: createCollectors() });

      return mockAddMessage.mock.calls.map(([args]) => args);
    };

    it('should warn about a tag in a site-level prefix', async () => {
      const calls = await parseSite({
        media_libraries: { aws_s3: { prefix: '{{fields.release}}/' } },
      });

      expect(calls).toEqual([
        expect.objectContaining({ type: 'warning', strKey: 'site_library_prefix_template' }),
      ]);
    });

    it('should warn about a tag in the legacy site-level option', async () => {
      const calls = await parseSite({
        media_library: { name: 'aws_s3', prefix: '{{fields.release}}/' },
      });

      expect(calls).toHaveLength(1);
    });

    it('should accept a site-level prefix without tags', async () => {
      expect(await parseSite({ media_libraries: { aws_s3: { prefix: 'uploads/' } } })).toEqual([]);
      expect(await parseSite({ media_libraries: { aws_s3: false } })).toEqual([]);
      expect(await parseSite({})).toEqual([]);
    });

    it('should accept a tag in a field-level prefix', async () => {
      const { strKeys } = await parse({
        media_libraries: { aws_s3: { prefix: '{{fields.release}}/' } },
      });

      expect(strKeys).toEqual([]);
    });
  });

  describe('transformations validation', () => {
    it('should accept a valid option map', async () => {
      const { strKeys } = await parseTransformations({
        raster_image: { format: 'webp', quality: 85, width: 1920, height: 1080 },
        jpeg: { quality: 0 },
        png: { quality: 100 },
        avif: {},
        gif: {},
        webp: {},
        svg: { optimize: true },
      });

      expect(strKeys).toEqual([]);
    });

    it('should accept an undefined option map', async () => {
      const { strKeys } = await parseTransformations(undefined);

      expect(strKeys).toEqual([]);
    });

    it('should reject an unsupported key', async () => {
      const { strKeys, calls } = await parseTransformations({ tiff: { format: 'webp' } });

      expect(strKeys).toEqual(['invalid_transformation_key']);
      expect(calls[0].values).toEqual({ key: 'tiff' });
    });

    it('should reject an invalid quality', async () => {
      const { strKeys, calls } = await parseTransformations({
        jpeg: { quality: 'high' },
        png: { quality: 85.5 },
        webp: { quality: 101 },
        gif: { quality: -1 },
      });

      expect(strKeys).toEqual([
        'invalid_transformation_quality',
        'invalid_transformation_quality',
        'invalid_transformation_quality',
        'invalid_transformation_quality',
      ]);

      expect(calls[0].values).toEqual({ key: 'jpeg' });
    });

    it('should reject an invalid width or height', async () => {
      const { strKeys, calls } = await parseTransformations({
        jpeg: { width: 'large', height: 0 },
        png: { width: -1 },
        webp: { height: 1.5 },
      });

      expect(strKeys).toEqual([
        'invalid_transformation_size',
        'invalid_transformation_size',
        'invalid_transformation_size',
        'invalid_transformation_size',
      ]);

      expect(calls.map(({ values }) => values)).toEqual([
        { key: 'jpeg', prop: 'width' },
        { key: 'jpeg', prop: 'height' },
        { key: 'png', prop: 'width' },
        { key: 'webp', prop: 'height' },
      ]);
    });
  });

  describe('folders validation', () => {
    /**
     * Parse a field-level `folders` option with the given site configuration.
     * @param {any} folders `folders` option.
     * @param {Record<string, any>} [cmsConfig] Site configuration.
     * @returns {Promise<Record<string, any>[]>} Reported messages.
     */
    const parseFolders = async (folders, cmsConfig = {}) => {
      const { parseMediaLibraries } = await import('./media-libraries.js');

      parseMediaLibraries({
        config: {
          name: 'file',
          widget: 'file',
          media_libraries: { default: { config: { folders } } },
        },
        context: { cmsConfig: /** @type {any} */ (cmsConfig) },
        collectors: createCollectors(),
      });

      return mockAddMessage.mock.calls.map(([args]) => args);
    };

    it('should accept the standard folders and existing asset collections', async () => {
      const calls = await parseFolders(
        ['field', 'entry', 'file', 'collection', 'global', 'assets:icons'],
        { asset_collections: [{ name: 'icons', media_folder: 'static/icons' }] },
      );

      expect(calls).toEqual([]);
    });

    it('should warn about an unknown folder', async () => {
      const calls = await parseFolders(['field', 'Global', 'assets:logos', 'icons'], {
        asset_collections: [{ name: 'icons', media_folder: 'static/icons' }],
      });

      expect(calls.map(({ type, strKey, values }) => ({ type, strKey, values }))).toEqual([
        { type: 'warning', strKey: 'invalid_library_folder', values: { key: 'Global' } },
        { type: 'warning', strKey: 'invalid_library_folder', values: { key: 'assets:logos' } },
        { type: 'warning', strKey: 'invalid_library_folder', values: { key: 'icons' } },
      ]);
    });

    it('should warn about an empty list', async () => {
      const calls = await parseFolders([]);

      expect(calls.map(({ type, strKey }) => ({ type, strKey }))).toEqual([
        { type: 'warning', strKey: 'empty_library_folders' },
      ]);
    });

    it('should warn about an asset collection without a site configuration', async () => {
      const { parseMediaLibraries } = await import('./media-libraries.js');

      parseMediaLibraries({
        config: { media_libraries: { default: { config: { folders: ['assets:icons'] } } } },
        context: {},
        collectors: createCollectors(),
      });

      expect(mockAddMessage.mock.calls.map(([{ strKey }]) => strKey)).toEqual([
        'invalid_library_folder',
      ]);
    });

    it('should check the legacy media_library option', async () => {
      const { strKeys } = await parse({ media_library: { config: { folders: ['nope'] } } });

      expect(strKeys).toEqual(['invalid_library_folder']);
    });

    it('should not check the shared all options, which don’t take folders', async () => {
      const { strKeys } = await parse({ media_libraries: { all: { folders: ['nope'] } } });

      expect(strKeys).toEqual([]);
    });

    it('should leave non-string items and a non-array option to the schema', async () => {
      expect(await parseFolders([1, null])).toEqual([]);
      expect(await parseFolders('global')).toEqual([]);
    });
  });

  describe('thumbnail option', () => {
    /**
     * Parse a site-level `thumbnail` option.
     * @param {any} thumbnail Option value.
     * @returns {Promise<string[]>} Reported message keys.
     */
    const parseThumbnail = async (thumbnail) => {
      const { parseMediaLibraries } = await import('./media-libraries.js');
      const config = { media_libraries: { default: { config: { thumbnail } } } };
      const collectors = createCollectors();

      parseMediaLibraries({
        config,
        context: { cmsConfig: /** @type {any} */ (config) },
        collectors,
      });

      return mockAddMessage.mock.calls.map(([{ strKey }]) => strKey);
    };

    it.each([
      '/thumbnails/{{sha}}.webp',
      ' /thumbnails/{{ sha }}.webp ',
      'https://cdn.example.com/{{sha}}',
      'http://localhost:4321/{{sha}}.webp',
      '',
      '  ',
      true,
    ])('should accept %j, leaving types to the schema', async (value) => {
      expect(await parseThumbnail(value)).toEqual([]);
    });

    it.each([
      '/thumbnails/a.webp',
      '/thumbnails/{{slug}}/{{sha}}.webp',
      '/thumbnails/{{sha | upper}}.webp',
      '/thumbnails/\\{{sha}}.webp',
    ])('should reject the %j template', async (value) => {
      expect(await parseThumbnail(value)).toEqual(['invalid_asset_thumbnail_template']);
    });

    it.each([
      'thumbnails/{{sha}}.webp',
      '//cdn.example.com/{{sha}}',
      '/\\cdn.example.com/{{sha}}',
      'http://cdn.example.com/{{sha}}',
      'https://[/{{sha}}',
      'data:image/png,{{sha}}',
    ])('should reject the %j URL', async (value) => {
      expect(await parseThumbnail(value)).toEqual(['invalid_asset_thumbnail_url']);
    });

    it('should report both problems', async () => {
      expect(await parseThumbnail('thumbnails/a.webp')).toEqual([
        'invalid_asset_thumbnail_template',
        'invalid_asset_thumbnail_url',
      ]);
    });

    it('should validate the legacy option', async () => {
      const { parseMediaLibraries } = await import('./media-libraries.js');
      const config = { media_library: { config: { thumbnail: '/a.webp' } } };

      parseMediaLibraries({
        config,
        context: { cmsConfig: /** @type {any} */ (config) },
        collectors: createCollectors(),
      });

      expect(mockAddMessage.mock.calls.map(([{ strKey }]) => strKey)).toEqual([
        'invalid_asset_thumbnail_template',
      ]);
    });

    it.each([
      { media_libraries: { default: { config: { thumbnail: '/{{sha}}' } } } },
      { media_libraries: { all: { thumbnail: '/{{sha}}' } } },
      { media_library: { config: { thumbnail: '/{{sha}}' } } },
    ])('should warn about the option in a field', async (config) => {
      // `parse()` passes a site configuration other than the one parsed
      const { calls } = await parse(config);

      expect(calls).toEqual([
        expect.objectContaining({ type: 'warning', strKey: 'ignored_asset_thumbnail' }),
      ]);
    });

    it('should warn about the option in the shared options at the site level', async () => {
      const { parseMediaLibraries } = await import('./media-libraries.js');
      const config = { media_libraries: { all: { thumbnail: '/{{sha}}' } } };

      parseMediaLibraries({
        config,
        context: { cmsConfig: /** @type {any} */ (config) },
        collectors: createCollectors(),
      });

      expect(mockAddMessage.mock.calls.map(([{ strKey }]) => strKey)).toEqual([
        'ignored_asset_thumbnail',
      ]);
    });
  });
});
