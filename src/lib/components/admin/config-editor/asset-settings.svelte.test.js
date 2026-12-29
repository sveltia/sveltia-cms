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
        asset_collections: { type: 'array', items: { $ref: '#/definitions/AssetCollection' } },
      },
    },
    AssetCollection: {
      type: 'object',
      properties: { media_folder: { type: 'string' }, name: { type: 'string' } },
      required: ['media_folder', 'name'],
    },
    AssetMetadataField: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        widget: { type: 'string', enum: ['string', 'text'] },
      },
      required: ['name'],
    },
    AssetLibraryOptions: { type: 'object', properties: { readonly: { type: 'boolean' } } },
    GlobalDefaultMediaLibraryConfig: {
      type: 'object',
      properties: {
        metadata: { type: 'boolean' },
        fields: { type: 'array', items: { $ref: '#/definitions/AssetMetadataField' } },
        ...libraryProperties,
      },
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
        imagekit: { $ref: '#/definitions/ImageKit' },
        stock_assets: {
          anyOf: [{ type: 'boolean', const: false }, { $ref: '#/definitions/StockMediaLibrary' }],
        },
      },
    },
    ImageKit: {
      type: 'object',
      // The options passed on to the widget are free-form
      properties: { url_endpoint: { type: 'string' }, config: { type: 'object' } },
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

  test('edits the asset collections and the custom metadata fields', async () => {
    /** @type {Record<string, any>} */
    const config = $state({});

    await render(AssetSettings, { config });

    await page
      .getByRole('toolbar', { name: 'asset_collections' })
      .getByRole('button', { name: 'Add' })
      .click();
    await page.getByRole('textbox', { name: 'name', exact: true }).fill('images');
    await page
      .getByRole('toolbar', { name: 'fields' })
      .getByRole('button', { name: 'Add' })
      .click();
    await page.getByRole('textbox', { name: 'name', exact: true }).nth(1).fill('credit');

    await expect
      .poll(() => config)
      .toEqual({
        asset_collections: [{ media_folder: '', name: 'images' }],
        media_libraries: { default: { config: { fields: [{ name: 'credit' }] } } },
      });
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

  test('sets ImageKit’s URL endpoint globally, keeping its free-form options', async () => {
    /** @type {Record<string, any>} */
    const config = $state({ media_libraries: { imagekit: { config: { initialView: {} } } } });

    await render(AssetSettings, { config });

    // Open, as it’s set, like the group of the other libraries
    await page.getByRole('textbox', { name: 'url_endpoint' }).fill('https://ik.imagekit.io/x');

    await expect
      .poll(() => config.media_libraries.imagekit)
      .toEqual({ config: { initialView: {} }, url_endpoint: 'https://ik.imagekit.io/x' });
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
