// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest';

import { assetMetadataFiles } from '$lib/services/assets/metadata';
import {
  getAssetTagChoices,
  getAssetTagLabels,
  getAssetTagSelectorOptions,
} from '$lib/services/assets/tags';
import { getCollection } from '$lib/services/contents/collection';
import { getOptions, getRefEntries } from '$lib/services/contents/fields/relation/helpers';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';

vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/fields/relation/helpers', () => ({
  getOptions: vi.fn(() => [
    { label: 'Farm Life', value: 'farm', searchValue: 'Farm Life' },
    { label: 'Seaside', value: 'sea', searchValue: 'Seaside' },
    { label: 'Seven', value: 7, searchValue: 'Seven' },
  ]),
  getRefEntries: vi.fn(() => []),
}));
vi.mock('$lib/services/integrations/media-libraries/default', () => ({
  getDefaultMediaLibraryOptions: vi.fn(() => ({ config: {} })),
}));

/**
 * Set the metadata of the assets.
 * @param {Record<string, Record<string, any>>} map Metadata keyed by asset path.
 */
const setMetadata = (map) => {
  assetMetadataFiles.current = Object.entries(map).map(([path, data]) => ({
    path: `.sveltia/media/${path}.json`,
    name: `${path}.json`,
    sha: 'abc',
    size: 0,
    text: JSON.stringify(data),
    type: 'assetMetadata',
  }));
};

const TAG_OPTIONS = { collection: 'tags', display_fields: ['title'] };

describe('getAssetTagChoices()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(/** @type {any} */ ({ config: {} }));
  });

  test('suggests the tags already given to the assets, letting any tag be entered', () => {
    setMetadata({ 'a.jpg': { tags: ['sea', 'barn'] } });

    expect(getAssetTagChoices()).toEqual({
      options: [
        { label: 'barn', value: 'barn', searchValue: 'barn' },
        { label: 'sea', value: 'sea', searchValue: 'sea' },
      ],
      restricted: false,
    });
  });

  test('offers the entries of the configured collection alone', () => {
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { tags: TAG_OPTIONS } }),
    );
    vi.mocked(getCollection).mockReturnValueOnce(
      /** @type {any} */ ({ _i18n: { defaultLocale: 'en' } }),
    );

    const { options, restricted } = getAssetTagChoices();

    expect(restricted).toBe(true);
    // A number taken as the value is turned into a string, as a tag is stored as one
    expect(options.map(({ value }) => value)).toEqual(['farm', 'sea', '7']);
    expect(getAssetTagLabels(['7'], options)).toEqual(['Seven']);

    const fieldConfig = {
      name: 'tags',
      widget: 'relation',
      multiple: true,
      collection: 'tags',
      display_fields: ['title'],
    };

    expect(getRefEntries).toHaveBeenCalledWith(fieldConfig);
    expect(getOptions).toHaveBeenCalledWith({ locale: 'en', fieldConfig, refEntries: [] });

    // The same field configuration is used again, so the options are cached; a missing
    // collection is read in the default locale
    getAssetTagChoices();
    expect(vi.mocked(getOptions).mock.lastCall?.[0].fieldConfig).toBe(
      vi.mocked(getOptions).mock.calls[0][0].fieldConfig,
    );
    expect(vi.mocked(getOptions).mock.lastCall?.[0].locale).toBe('_default');
  });
});

describe('getAssetTagSelectorOptions()', () => {
  test('adds the tags that aren’t among the options', () => {
    const options = [{ label: 'Seaside', value: 'sea', searchValue: 'Seaside' }];

    expect(getAssetTagSelectorOptions(options, ['sea', 'barn'])).toEqual([
      { label: 'Seaside', value: 'sea', searchValue: 'Seaside' },
      { label: 'barn', value: 'barn', searchValue: 'barn' },
    ]);
  });
});

describe('getAssetTagLabels()', () => {
  test('labels the tags as the collection does, or with themselves', () => {
    expect(
      getAssetTagLabels(['farm', 'barn'], [{ label: 'Farm Life', value: 'farm', searchValue: '' }]),
    ).toEqual(['Farm Life', 'barn']);
    // With the options of the current configuration
    expect(getAssetTagLabels(['farm'])).toEqual(['farm']);

    // The labels of the same options are looked up again
    const options = [{ label: 'Seven', value: '7', searchValue: '' }];

    expect(getAssetTagLabels(['7'], options)).toEqual(['Seven']);
    expect(getAssetTagLabels(['7', '8'], options)).toEqual(['Seven', '8']);
  });
});
