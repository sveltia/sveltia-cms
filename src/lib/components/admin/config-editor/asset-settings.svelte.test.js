import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';

import AssetSettings from './asset-settings.svelte';

vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

const libraryProperties = {
  max_file_size: { type: 'number' },
  transformations: { $ref: '#/definitions/ImageTransformations' },
};

const SCHEMA = {
  definitions: {
    CmsConfig: {
      properties: {
        media_folder: { type: 'string' },
        site_url: { type: 'string' },
        asset_library: { $ref: '#/definitions/AssetLibraryOptions' },
      },
    },
    AssetLibraryOptions: { type: 'object', properties: { readonly: { type: 'boolean' } } },
    GlobalDefaultMediaLibraryConfig: {
      type: 'object',
      properties: { metadata: { type: 'boolean' }, ...libraryProperties },
    },
    SharedMediaLibraryOptions: { type: 'object', properties: libraryProperties },
    ImageTransformations: {
      type: 'object',
      properties: { raster_image: { $ref: '#/definitions/RasterImageTransformationOptions' } },
    },
    RasterImageTransformationOptions: {
      type: 'object',
      properties: { width: { type: 'number' }, fit: { $ref: '#/definitions/ImageFit' } },
    },
    ImageFit: { type: 'string', enum: ['scale-down', 'cover'] },
    MediaLibraries: {
      type: 'object',
      properties: {
        all: { $ref: '#/definitions/SharedMediaLibraryOptions' },
        stock_assets: {
          anyOf: [{ type: 'boolean', const: false }, { $ref: '#/definitions/StockMediaLibrary' }],
        },
      },
    },
    StockMediaLibrary: {
      type: 'object',
      properties: { providers: { type: 'array', items: { type: 'string' } } },
    },
  },
};

describe('AssetSettings', () => {
  beforeEach(() => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
  });

  test('edits the folders and the Asset Library options', async () => {
    /** @type {Record<string, any>} */
    const config = $state({});

    await render(AssetSettings, { config });

    await page.getByRole('textbox', { name: 'media_folder' }).fill('static/uploads');
    await page.getByRole('button', { name: 'asset_library' }).click();
    await page.getByRole('combobox', { name: 'readonly' }).click();
    await page.getByRole('option', { name: 'true' }).click();

    await expect
      .poll(() => config)
      .toEqual({ media_folder: 'static/uploads', asset_library: { readonly: true } });
    await expect.element(page.getByRole('textbox', { name: 'site_url' })).not.toBeInTheDocument();
  });

  test('edits the image transformations of the repository', async () => {
    /** @type {Record<string, any>} */
    const config = $state({});

    await render(AssetSettings, { config });

    // The collapsed group of the shared options has the same ones
    const group = page.getByRole('group', { name: 'media_libraries.default.config' });

    await group.getByRole('button', { name: 'transformations' }).click();
    await group.getByRole('button', { name: 'raster_image' }).click();
    await group.getByRole('combobox', { name: 'fit' }).click();
    await page.getByRole('option', { name: 'cover' }).click();

    await expect
      .poll(() => config)
      .toEqual({
        media_libraries: {
          default: { config: { transformations: { raster_image: { fit: 'cover' } } } },
        },
      });
  });

  test('edits the options where the configuration has them', async () => {
    /** @type {Record<string, any>} */
    const config = $state({
      media_libraries: { all: { transformations: { raster_image: { width: 800 } } } },
    });

    await render(AssetSettings, { config });

    // Open, as it’s set
    const width = page.getByRole('spinbutton', { name: 'width' });

    await expect.element(width).toHaveValue('800');
    await width.fill('1600');
    await expect
      .poll(() => config.media_libraries)
      .toEqual({ all: { transformations: { raster_image: { width: 1600 } } } });

    // The options of the repository don’t have the shared one
    await page.getByRole('button', { name: 'media_libraries.default.config' }).click();
    await expect.element(page.getByRole('combobox', { name: 'metadata' })).toBeVisible();
    expect(page.getByRole('button', { name: 'transformations' }).elements()).toHaveLength(1);
  });

  test('stops offering an option for the repository once it’s shared', async () => {
    /** @type {Record<string, any>} */
    const config = $state({});

    await render(AssetSettings, { config });

    const repository = page.getByRole('group', { name: 'media_libraries.default.config' });
    const shared = page.getByRole('group', { name: 'media_libraries.all' });
    const size = shared.getByRole('spinbutton', { name: 'max_file_size' });
    const repositorySize = repository.getByRole('spinbutton', { name: 'max_file_size' });

    await expect.element(repositorySize).toBeVisible();
    await shared.getByRole('button', { name: 'media_libraries.all' }).click();
    await size.fill('1000');
    await expect.element(repositorySize).not.toBeInTheDocument();
    await size.clear();
    await expect.element(repositorySize).toBeVisible();
  });

  test('tells once that there is no schema', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue(undefined);
    await render(AssetSettings, { config: {} });

    await expect.element(page.getByText(/this build of the CMS doesn’t include/)).toBeVisible();
    await expect.element(page.getByRole('button')).not.toBeInTheDocument();
  });
});
