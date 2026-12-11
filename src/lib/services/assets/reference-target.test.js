import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';

const { mockGetAssetPublicURL, mockAllAssetFolders, mockGetAssetFoldersByPath } = vi.hoisted(
  () => ({
    mockGetAssetPublicURL: vi.fn(),
    mockAllAssetFolders: { current: /** @type {any[]} */ ([]) },
    mockGetAssetFoldersByPath: vi.fn(),
  }),
);

vi.mock('$lib/services/assets/info', () => ({ getAssetPublicURL: mockGetAssetPublicURL }));
vi.mock('$lib/services/assets/folders', () => ({
  allAssetFolders: mockAllAssetFolders,
  getAssetFoldersByPath: mockGetAssetFoldersByPath,
}));
vi.mock('$lib/services/assets/entry-folder', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  // The folder a new entry of the collection is stored in, below a folder named after the locale
  // other than English, as with the `multiple_root_folders` i18n structure
  getAssetFolderBasePath: vi.fn(({ folder, locale }) =>
    locale === 'en' || locale === '_default'
      ? folder.internalPath
      : `${locale}/${folder.internalPath}`,
  ),
}));
vi.mock('$lib/services/contents/collection', () => ({
  // The `multilingual` collection has two locales, any other none
  getCollection: vi.fn((name) =>
    name === 'missing'
      ? undefined
      : { _i18n: { allLocales: name === 'multilingual' ? ['en', 'fr'] : ['_default'] } },
  ),
}));

describe('getAssetReferenceTarget', () => {
  beforeEach(() => {
    mockGetAssetPublicURL.mockReturnValue('/images/a.png');
    mockGetAssetFoldersByPath.mockReturnValue([]);
    // A new list each time, as the folder paths are worked out once per list
    mockAllAssetFolders.current = [];
  });

  test('returns the public path of the asset', () => {
    const asset = /** @type {any} */ ({ path: 'static/images/a.png', folder: {} });

    expect(getAssetReferenceTarget(asset)).toEqual({ url: '/images/a.png' });
    expect(mockGetAssetPublicURL).toHaveBeenCalledWith(asset, {
      allowSpecial: true,
      pathOnly: true,
    });
  });

  test('returns the asset itself if it has no public path', () => {
    mockGetAssetPublicURL.mockReturnValue(undefined);

    const asset = /** @type {any} */ ({ path: 'static/images/a.png', folder: {} });

    expect(getAssetReferenceTarget(asset)).toEqual({ asset });
  });

  test('returns the asset itself if its public path is relative', () => {
    // An empty public folder stores a bare path, which another collection’s media folder can hold a
    // different file at
    const asset = /** @type {any} */ ({ path: 'static/posts/photo.jpg', folder: {} });

    ['photo.jpg', 'sub/photo.jpg', './photo.jpg', '../images/photo.jpg'].forEach((url) => {
      mockGetAssetPublicURL.mockReturnValue(url);
      expect(getAssetReferenceTarget(asset)).toEqual({ asset });
    });
  });

  test('returns a public path that refers to one file only', () => {
    const asset = /** @type {any} */ ({ path: 'src/assets/photo.jpg', folder: {} });

    ['@assets/photo.jpg', 'https://cdn.example.com/photo.jpg'].forEach((url) => {
      mockGetAssetPublicURL.mockReturnValue(url);
      expect(getAssetReferenceTarget(asset)).toEqual({ url });
    });
  });

  test('returns the asset itself in an entry-relative folder without looking up the path', () => {
    const asset = /** @type {any} */ ({
      path: 'content/post/a.png',
      folder: { entryRelative: true },
    });

    expect(getAssetReferenceTarget(asset)).toEqual({ asset });
    expect(mockGetAssetPublicURL).not.toHaveBeenCalled();
  });

  describe('with another folder at the same place', () => {
    /** @type {any} */
    const asset = { path: 'src/content/media/images/photo.png', folder: {} };

    beforeEach(() => {
      mockGetAssetPublicURL.mockReturnValue('/src/content/media/images/photo.png');
    });

    test('returns the asset itself if the other folder has a relative public path', () => {
      // A field-level folder at the same place as the global one, storing a path relative to the
      // entry, e.g. `../media/images/photo.png`
      mockGetAssetFoldersByPath.mockReturnValue([
        { internalPath: 'src/content/media/images', publicPath: '../media/images' },
        { internalPath: 'src/content/media/images', publicPath: '/src/content/media/images' },
      ]);

      expect(getAssetReferenceTarget(asset)).toEqual({ asset });
    });

    test('returns the public path if every other folder has an absolute one', () => {
      mockGetAssetFoldersByPath.mockReturnValue([
        { internalPath: 'src/content/media/images', publicPath: '/media' },
        { internalPath: 'src/content/media/images', publicPath: '@media' },
        { internalPath: 'src/content/media/images', publicPath: undefined },
      ]);

      expect(getAssetReferenceTarget(asset)).toEqual({
        url: '/src/content/media/images/photo.png',
      });
    });

    test('returns the asset itself if an entry-relative folder outside the entry’s is there', () => {
      mockAllAssetFolders.current = [
        {
          collectionName: 'artworks',
          entryRelative: true,
          internalPath: 'src/content/artworks',
          internalSubPath: '../media/images',
        },
      ];

      expect(getAssetReferenceTarget(asset)).toEqual({ asset });
      // An asset in a subfolder too
      expect(
        getAssetReferenceTarget({ ...asset, path: 'src/content/media/images/a/b.png' }),
      ).toEqual({ asset: { ...asset, path: 'src/content/media/images/a/b.png' } });
    });

    test('returns the asset itself if the folder is there for any locale', () => {
      mockAllAssetFolders.current = [
        {
          collectionName: 'multilingual',
          entryRelative: true,
          internalPath: 'src/content/artworks',
          internalSubPath: '../media/images',
        },
      ];

      const frenchAsset = { ...asset, path: 'fr/src/content/media/images/photo.png' };

      expect(getAssetReferenceTarget(asset)).toEqual({ asset });
      expect(getAssetReferenceTarget(frenchAsset)).toEqual({ asset: frenchAsset });
    });

    test('returns the public path unless an entry-relative folder is there for every entry', () => {
      mockAllAssetFolders.current = [
        // Elsewhere
        {
          collectionName: 'posts',
          entryRelative: true,
          internalPath: 'src/content/posts',
          internalSubPath: '../images',
        },
        // Within the entry’s folder
        {
          collectionName: 'pages',
          entryRelative: true,
          internalPath: 'src/content/media',
          internalSubPath: 'images',
        },
        // Named after each entry
        {
          collectionName: 'notes',
          entryRelative: true,
          internalPath: 'src/content/notes/{{slug}}',
          internalSubPath: '../../media/{{slug}}',
        },
        // Outside the repository
        {
          collectionName: 'root',
          entryRelative: true,
          internalPath: '',
          internalSubPath: '../media',
        },
        // A custom editor component’s folder, relative to any entry
        {
          entryRelative: true,
          internalPath: 'src/content/artworks',
          internalSubPath: '../media/images',
        },
        // A collection that isn’t configured
        {
          collectionName: 'missing',
          entryRelative: true,
          internalPath: 'src/content/artworks',
          internalSubPath: '../media/images',
        },
        // Not entry-relative
        {
          collectionName: 'files',
          internalPath: 'src/content/artworks',
          internalSubPath: '../media/images',
        },
      ];

      expect(getAssetReferenceTarget(asset)).toEqual({
        url: '/src/content/media/images/photo.png',
      });
    });
  });
});
