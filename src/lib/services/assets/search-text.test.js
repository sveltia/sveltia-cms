// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest';

import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { getAssetSearchContext, getAssetSearchText } from '$lib/services/assets/search-text';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';

vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/fields/relation/helpers', () => ({
  getOptions: vi.fn(() => [{ label: 'Farm Life', value: 'farm', searchValue: 'Farm Life' }]),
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

describe('getAssetSearchText()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(/** @type {any} */ ({ config: {} }));
  });

  test('combines the name and the plain text of the metadata', () => {
    setMetadata({
      'a.jpg': {
        credit: 'Photo by <a href="https://example.com/">Ana &amp; Lima</a> on Pexels',
        alt: { en: 'A red barn', ja: '赤い納屋' },
        description: { en: 'On a hill' },
        license: { name: 'Pexels License' },
        tags: ['farm'],
      },
      'b.jpg': { source: { service: 'picsum' } },
    });

    const text =
      'a.jpg Photo by Ana & Lima on Pexels A red barn 赤い納屋 On a hill Pexels License farm';

    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg')).toBe(text);
    // From the cache
    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg')).toBe(text);
    expect(getAssetSearchText({ path: 'b.jpg' }, 'b.jpg')).toBe('b.jpg');
    expect(getAssetSearchText({ path: 'c.jpg' }, 'c.jpg')).toBe('c.jpg');
  });

  test('adds the labels of the tags and the text of the custom properties, once configured', () => {
    setMetadata({ 'a.jpg': { credit: 'Photo by Jane', tags: ['farm'] } });

    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg')).toBe('a.jpg Photo by Jane farm');

    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { tags: { collection: 'tags' } } }),
    );

    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg')).toBe(
      'a.jpg Photo by Jane farm Farm Life',
    );

    setMetadata({ 'a.jpg': { fields: { location: 'Hokkaido' } } });

    // Without any custom properties configured, from the cache
    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg')).toBe('a.jpg');
    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg')).toBe('a.jpg');

    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { fields: [{ name: 'location' }] } }),
    );

    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg')).toBe('a.jpg Hokkaido');
  });

  test('uses the given context instead of reading the configuration for each asset', () => {
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
      /** @type {any} */ ({
        config: { tags: { collection: 'tags' }, fields: [{ name: 'location' }] },
      }),
    );
    setMetadata({
      'a.jpg': { tags: ['farm'] },
      'b.jpg': { fields: { location: 'Hokkaido' } },
    });

    const context = getAssetSearchContext();

    // Nothing is read until an asset with metadata needs it
    expect(getDefaultMediaLibraryOptions).not.toHaveBeenCalled();
    expect(getAssetSearchText({ path: 'none.jpg' }, 'none.jpg', context)).toBe('none.jpg');
    expect(getDefaultMediaLibraryOptions).not.toHaveBeenCalled();

    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg', context)).toBe('a.jpg farm Farm Life');
    expect(getAssetSearchText({ path: 'b.jpg' }, 'b.jpg', context)).toBe('b.jpg Hokkaido');

    // Each part is read once, then reused for the other assets
    vi.mocked(getDefaultMediaLibraryOptions).mockClear();
    setMetadata({
      'c.jpg': { tags: ['farm'] },
      'd.jpg': { fields: { location: 'Tokyo' } },
    });

    expect(getAssetSearchText({ path: 'c.jpg' }, 'c.jpg', context)).toBe('c.jpg farm Farm Life');
    expect(getAssetSearchText({ path: 'd.jpg' }, 'd.jpg', context)).toBe('d.jpg Tokyo');
    expect(getDefaultMediaLibraryOptions).not.toHaveBeenCalled();
  });

  test('doesn’t parse an empty credit', () => {
    const parseFromString = vi.spyOn(DOMParser.prototype, 'parseFromString');

    setMetadata({ 'a.jpg': { alt: { en: 'A red barn' } }, 'b.jpg': { credit: 'Photo by Jane' } });

    expect(getAssetSearchText({ path: 'a.jpg' }, 'a.jpg')).toBe('a.jpg A red barn');
    expect(parseFromString).not.toHaveBeenCalled();
    expect(getAssetSearchText({ path: 'b.jpg' }, 'b.jpg')).toBe('b.jpg Photo by Jane');
    expect(parseFromString).toHaveBeenCalledOnce();

    parseFromString.mockRestore();
  });
});
