import { describe, expect, test, vi } from 'vitest';

import {
  getAssetFolderBasePath,
  getEntryAssetFolderPath,
  getExistingEntryAssetFolderPath,
  getNewEntryAssetFolderPath,
  getOwnedEntryFolderPath,
  isOutsideEntryFolder,
} from '$lib/services/assets/entry-folder';
import { getCollection } from '$lib/services/contents/collection';
import { createMockAssetFolder } from '$lib/test/factories';

vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));

describe('Test getOwnedEntryFolderPath()', () => {
  /**
   * Create an entry collection.
   * @param {Record<string, any>} [props] Properties to override.
   * @returns {any} Collection.
   */
  const createCollection = (props = {}) => ({
    name: 'blog',
    folder: 'content/blog',
    fields: [],
    _type: 'entry',
    _file: { basePath: 'content/blog', subPath: undefined },
    ...props,
  });

  test('returns the folder holding an entry file with a fixed name', () => {
    const collection = createCollection({
      _file: { basePath: 'content/blog', subPath: '{{slug}}/index' },
    });

    expect(getOwnedEntryFolderPath(collection, 'content/blog/hello-world/index.md')).toBe(
      'content/blog/hello-world',
    );
  });

  test('returns the folder named after an entry file whose name is the slug', () => {
    const collection = createCollection({
      _file: { basePath: 'content/blog', subPath: '{{year}}/{{month}}/{{slug}}' },
    });

    expect(getOwnedEntryFolderPath(collection, 'content/blog/2025/06/hello-world.md')).toBe(
      'content/blog/2025/06/hello-world',
    );
  });

  test('returns the folder holding the index file of a collection with nested entries', () => {
    const collection = createCollection({
      nested: { depth: 100 },
      meta: { path: { index_file: '_index' } },
    });

    expect(getOwnedEntryFolderPath(collection, 'content/pages/about/_index.md')).toBe(
      'content/pages/about',
    );
    expect(getOwnedEntryFolderPath(collection, 'content/pages/about/_index.fr.md')).toBe(
      'content/pages/about',
    );
    expect(getOwnedEntryFolderPath(collection, 'content/pages/about/notes.md')).toBeUndefined();
  });

  test('returns nothing for an entry sharing the collection folder', () => {
    expect(
      getOwnedEntryFolderPath(createCollection(), 'content/blog/hello-world.md'),
    ).toBeUndefined();
    expect(
      getOwnedEntryFolderPath(
        createCollection({ _file: { basePath: 'content/blog', subPath: '{{slug}}' } }),
        'content/blog/hello-world.md',
      ),
    ).toBeUndefined();
  });

  test('returns nothing for a file collection', () => {
    expect(
      getOwnedEntryFolderPath(/** @type {any} */ ({ _type: 'file' }), 'data/settings.json'),
    ).toBeUndefined();
  });
});

describe('Test getEntryAssetFolderPath()', () => {
  const ownFolderCollection = /** @type {any} */ ({
    name: 'blog',
    _type: 'entry',
    _file: { basePath: 'content/blog', subPath: '{{slug}}/index' },
  });

  const sharedFolderCollection = /** @type {any} */ ({
    name: 'blog',
    _type: 'entry',
    _file: { basePath: 'content/blog', subPath: undefined },
  });

  test('returns the folder the entry occupies', () => {
    expect(
      getEntryAssetFolderPath({
        collection: ownFolderCollection,
        entryFilePath: 'content/blog/hello/index.md',
        internalPath: 'content/blog',
      }),
    ).toBe('content/blog/hello');
  });

  test('returns the folder the entry file is stored in', () => {
    expect(
      getEntryAssetFolderPath({
        collection: sharedFolderCollection,
        entryFilePath: 'content/blog/en/hello.md',
        internalPath: 'content/blog',
      }),
    ).toBe('content/blog/en');
  });

  test('falls back to the internal path for a file at the repository root', () => {
    expect(
      getEntryAssetFolderPath({
        collection: sharedFolderCollection,
        entryFilePath: 'hello.md',
        internalPath: 'content/blog',
      }),
    ).toBe('content/blog');
  });

  test('returns the internal path for a file collection', () => {
    expect(
      getEntryAssetFolderPath({
        collection: /** @type {any} */ ({ name: 'data', _type: 'file' }),
        entryFilePath: 'data/settings.json',
        internalPath: 'static/uploads',
      }),
    ).toBe('static/uploads');
  });
});

describe('Test getExistingEntryAssetFolderPath()', () => {
  const entry = /** @type {any} */ ({
    locales: {
      en: { path: 'content/blog/en/2025/06/hello.md' },
      fr: { path: 'content/blog/fr/2025/06/hello.md' },
    },
  });

  test('returns the folder named after an entry in subfolders', () => {
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        name: 'blog',
        _type: 'entry',
        _file: { basePath: 'content/blog', subPath: '{{year}}/{{month}}/{{slug}}' },
      }),
    );

    expect(getExistingEntryAssetFolderPath({ entry, collectionName: 'blog' })).toBe(
      'content/blog/en/2025/06/hello',
    );
    expect(getExistingEntryAssetFolderPath({ entry, locale: 'fr', collectionName: 'blog' })).toBe(
      'content/blog/fr/2025/06/hello',
    );
    expect(getCollection).toHaveBeenCalledWith('blog');
  });

  test('returns the folder of the entry file for an entry sharing the collection folder', () => {
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({ name: 'blog', _type: 'entry', _file: { basePath: 'content/blog' } }),
    );

    expect(getExistingEntryAssetFolderPath({ entry, collectionName: 'blog' })).toBe(
      'content/blog/en/2025/06',
    );
  });

  test('returns the folder of the entry file without a collection', () => {
    vi.mocked(getCollection).mockReturnValue(undefined);

    expect(getExistingEntryAssetFolderPath({ entry, collectionName: 'missing' })).toBe(
      'content/blog/en/2025/06',
    );
    expect(getExistingEntryAssetFolderPath({ entry })).toBe('content/blog/en/2025/06');
    expect(getCollection).toHaveBeenCalledOnce();
  });

  test('returns the folder of a file collection’s file', () => {
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ name: 'data', _type: 'file' }));

    expect(
      getExistingEntryAssetFolderPath({
        entry: /** @type {any} */ ({ locales: { _default: { path: 'data/settings.json' } } }),
        collectionName: 'data',
      }),
    ).toBe('data');
  });
});

describe('Test isOutsideEntryFolder()', () => {
  test.each([
    [true, '../media/images', true],
    [true, '..', true],
    [true, '..images', false],
    [true, 'images', false],
    [true, undefined, false],
    [false, undefined, false],
  ])('entryRelative: %s, internalSubPath: %s', (entryRelative, internalSubPath, expected) => {
    expect(isOutsideEntryFolder(createMockAssetFolder({ entryRelative, internalSubPath }))).toBe(
      expected,
    );
  });
});

describe('Test getNewEntryAssetFolderPath()', () => {
  /**
   * Get the folder path.
   * @param {object} [options] Options.
   * @param {string} [options.subPath] Collection’s `path` option.
   * @param {Record<string, any>} [options._i18n] I18n configuration.
   * @param {string} [options.internalPath] Collection folder.
   * @param {string} [options.locale] Locale.
   * @param {Record<string, any>} [options.props] Other collection properties.
   * @returns {string} Path.
   */
  const getPath = ({ subPath, _i18n, internalPath = 'content/blog', locale, props } = {}) => {
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        name: 'blog',
        _type: 'entry',
        folder: 'content/blog',
        fields: [],
        _file: { subPath },
        _i18n: { structure: 'single_file', defaultLocale: 'en', ..._i18n },
        ...props,
      }),
    );

    return getNewEntryAssetFolderPath({
      folder: createMockAssetFolder({ collectionName: 'blog', entryRelative: true, internalPath }),
      locale,
    });
  };

  test('returns the folder of the entry', () => {
    expect(getPath()).toBe('content/blog');
    expect(getPath({ internalPath: '' })).toBe('');
    expect(getPath({ subPath: '{{slug}}/index' })).toBe('content/blog/{{slug}}');
    expect(getPath({ subPath: '{{year}}/{{slug}}' })).toBe('content/blog/{{year}}/{{slug}}');
  });

  test('returns the folder of an entry stored as an index file', () => {
    expect(
      getPath({ props: { nested: { depth: 100 }, meta: { path: { index_file: '_index' } } } }),
    ).toBe('content/blog/{{slug}}');
  });

  test('returns the folder of an entry for a field in an editor component', () => {
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        name: 'blog',
        _type: 'entry',
        _file: { basePath: 'content/blog', subPath: '{{slug}}/index' },
        _i18n: { structure: 'single_file', defaultLocale: 'en' },
      }),
    );

    expect(
      getNewEntryAssetFolderPath({
        folder: createMockAssetFolder({ entryRelative: true, internalPath: '' }),
        collectionName: 'blog',
      }),
    ).toBe('content/blog/{{slug}}');
  });

  test('returns the folder of the locale', () => {
    const multipleFolders = { structure: 'multiple_folders' };
    const multipleRootFolders = { structure: 'multiple_root_folders' };
    const omitDefault = { ...multipleFolders, omitDefaultLocaleFromFilePath: true };
    const placeholder = 'content/{{locale}}/blog';

    expect(getPath({ _i18n: multipleFolders })).toBe('content/blog/en');
    expect(getPath({ _i18n: multipleFolders, locale: 'fr' })).toBe('content/blog/fr');
    expect(getPath({ _i18n: multipleRootFolders, locale: 'fr' })).toBe('fr/content/blog');
    expect(getPath({ _i18n: omitDefault })).toBe('content/blog');
    expect(getPath({ _i18n: omitDefault, locale: 'fr' })).toBe('content/blog/fr');
    expect(getPath({ _i18n: multipleFolders, internalPath: placeholder })).toBe('content/en/blog');
    expect(getPath({ _i18n: omitDefault, internalPath: placeholder })).toBe('content/blog');
    expect(getPath({ _i18n: multipleRootFolders, internalPath: '' })).toBe('en');
    expect(getPath({ _i18n: { structure: 'multiple_files' } })).toBe('content/blog');
  });

  test('names the folder after the locale’s entry file with the `multiple_files` structure', () => {
    // As `getOwnedEntryFolderPath()` does for a saved entry; a folder outside it, like `../media`,
    // resolves the same either way
    expect(getPath({ subPath: '{{year}}/{{slug}}', _i18n: { structure: 'multiple_files' } })).toBe(
      'content/blog/{{year}}/{{slug}}.en',
    );
  });

  test('returns the folder path as is without an entry collection', () => {
    const folder = createMockAssetFolder({ entryRelative: true, internalPath: 'data' });

    expect(getNewEntryAssetFolderPath({ folder })).toBe('data');
    expect(getNewEntryAssetFolderPath({ folder: { ...folder, internalPath: undefined } })).toBe('');

    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ _type: 'file' }));
    expect(getNewEntryAssetFolderPath({ folder: { ...folder, collectionName: 'pages' } })).toBe(
      'data',
    );
  });
});

describe('Test getAssetFolderBasePath()', () => {
  test('returns the internal path of a folder within the entry’s or of a global folder', () => {
    const folder = createMockAssetFolder({ internalPath: 'static/images' });

    expect(getAssetFolderBasePath({ folder })).toBe('static/images');
    expect(
      getAssetFolderBasePath({
        folder: { ...folder, entryRelative: true, internalSubPath: 'images' },
      }),
    ).toBe('static/images');
    expect(getCollection).not.toHaveBeenCalled();
  });

  test('returns the folder of a new entry for a folder outside the entry’s', () => {
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        name: 'blog',
        _type: 'entry',
        _file: { basePath: 'content/blog', subPath: '{{slug}}/index' },
        _i18n: { structure: 'multiple_folders', defaultLocale: 'en' },
      }),
    );

    expect(
      getAssetFolderBasePath({
        folder: createMockAssetFolder({
          entryRelative: true,
          internalPath: 'content/blog',
          internalSubPath: '../media',
        }),
        collectionName: 'blog',
        locale: 'fr',
      }),
    ).toBe('content/blog/fr/{{slug}}');
  });
});
