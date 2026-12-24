import { beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { allEntryFolders, findEntryByPaths } from '$lib/services/contents';
import { getCollection, getValidCollections } from '$lib/services/contents/collection';
import {
  getCollectionFile,
  getCollectionFileEntry,
  getCollectionFileIndex,
  getCollectionFileLabel,
  getCollectionFilesByEntry,
  resolveCollectionAndFile,
} from '$lib/services/contents/collection/files';

// Mock dependencies
vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: undefined },
}));
vi.mock('$lib/services/contents', () => ({
  allEntryFolders: { current: undefined },
  findEntryByPaths: vi.fn(),
}));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(),
  getValidCollections: vi.fn(),
}));
vi.mock('$lib/services/contents/entry/collections', () => ({
  getAssociatedCollections: vi.fn(),
}));

describe('getCollectionFile()', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
  });

  test('returns file from collection by name', () => {
    const mockFile = {
      name: 'test-file',
      file: 'test.md',
      fields: [{ name: 'title', widget: 'string' }],
      _file: { extension: 'md', format: 'frontmatter' },
      _i18n: { defaultLocale: 'en' },
    };

    const mockCollection = {
      name: 'test-collection',
      _type: /** @type {'file'} */ ('file'),
      _i18n: { defaultLocale: 'en' },
      _fileMap: {
        'test-file': mockFile,
      },
    };

    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ (mockCollection));

    const result = getCollectionFile('test-collection', 'test-file');

    expect(result).toBe(mockFile);
    expect(getCollection).toHaveBeenCalledWith('test-collection');
  });

  test('returns file from collection object', () => {
    const mockFile = {
      name: 'test-file',
      file: 'test.md',
      fields: [{ name: 'title', widget: 'string' }],
      _file: { extension: 'md', format: 'frontmatter' },
      _i18n: { defaultLocale: 'en' },
    };

    const mockCollection = {
      name: 'test-collection',
      _type: /** @type {'file'} */ ('file'),
      _i18n: { defaultLocale: 'en' },
      _fileMap: {
        'test-file': mockFile,
      },
    };

    const result = getCollectionFile(/** @type {any} */ (mockCollection), 'test-file');

    expect(result).toBe(mockFile);
    expect(getCollection).not.toHaveBeenCalled();
  });

  test('returns undefined if no collection or file name is given', () => {
    const collection = /** @type {any} */ ({ name: 'pages', _type: 'file', _fileMap: {} });

    expect(getCollectionFile(undefined, 'test-file')).toBeUndefined();
    expect(getCollectionFile(collection, undefined)).toBeUndefined();
    expect(getCollection).not.toHaveBeenCalled();
  });

  test('returns undefined for the name of an `Object.prototype` member', () => {
    const mockCollection = { name: 'test-collection', _type: 'file', _fileMap: {} };

    ['constructor', 'toString', '__proto__'].forEach((name) => {
      expect(getCollectionFile(/** @type {any} */ (mockCollection), name)).toBeUndefined();
    });
  });

  test('returns undefined for non-existent collection', () => {
    vi.mocked(getCollection).mockReturnValue(undefined);

    const result = getCollectionFile('non-existent', 'test-file');

    expect(result).toBeUndefined();
  });

  test('returns undefined for entry collection (no _fileMap)', () => {
    const mockCollection = {
      name: 'entry-collection',
      _type: 'entry',
      folder: 'posts',
    };

    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ (mockCollection));

    const result = getCollectionFile('entry-collection', 'test-file');

    expect(result).toBeUndefined();
  });

  test('returns undefined for non-existent file', () => {
    const mockCollection = {
      name: 'test-collection',
      _type: 'file',
      _fileMap: {},
    };

    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ (mockCollection));

    const result = getCollectionFile('test-collection', 'non-existent-file');

    expect(result).toBeUndefined();
  });
});

describe('resolveCollectionAndFile()', () => {
  const collectionFile = { name: 'about', file: 'content/about.md' };
  const fileCollection = { name: 'pages', _type: 'file', _fileMap: { about: collectionFile } };
  const entryCollection = { name: 'posts', _type: 'entry', folder: 'content/posts' };

  test('returns the collection alone when no file name is given', () => {
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ (entryCollection));

    expect(resolveCollectionAndFile('posts', undefined)).toEqual({
      collection: entryCollection,
      collectionFile: undefined,
    });
    expect(getCollection).toHaveBeenCalledWith('posts');
  });

  test('returns the collection and its file when a file name is given', () => {
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ (fileCollection));

    expect(resolveCollectionAndFile('pages', 'about')).toEqual({
      collection: fileCollection,
      collectionFile,
    });
  });

  test('returns undefined for a non-existent collection', () => {
    vi.mocked(getCollection).mockReturnValue(undefined);

    expect(resolveCollectionAndFile('non-existent', undefined)).toBeUndefined();
    expect(resolveCollectionAndFile('non-existent', 'about')).toBeUndefined();
  });

  test('returns undefined for a non-existent file', () => {
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ (fileCollection));

    expect(resolveCollectionAndFile('pages', 'contact')).toBeUndefined();
  });

  test('returns undefined when a file name is given for an entry collection', () => {
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ (entryCollection));

    expect(resolveCollectionAndFile('posts', 'about')).toBeUndefined();
  });
});

describe('getCollectionFileLabel()', () => {
  test('returns label when provided', () => {
    const file = {
      name: 'test-file',
      label: 'Test File Label',
      file: 'test.md',
      fields: [],
      _file: { extension: 'md', format: 'frontmatter' },
      _i18n: { defaultLocale: 'en' },
    };

    expect(getCollectionFileLabel(/** @type {any} */ (file))).toBe('Test File Label');
  });

  test('returns name when label is not provided', () => {
    const file = {
      name: 'test-file',
      file: 'test.md',
      fields: [],
      _file: { extension: 'md', format: 'frontmatter' },
      _i18n: { defaultLocale: 'en' },
    };

    expect(getCollectionFileLabel(/** @type {any} */ (file))).toBe('test-file');
  });

  test('returns name when label is empty string', () => {
    const file = {
      name: 'test-file',
      label: '',
      file: 'test.md',
      fields: [],
      _file: { extension: 'md', format: 'frontmatter' },
      _i18n: { defaultLocale: 'en' },
    };

    expect(getCollectionFileLabel(/** @type {any} */ (file))).toBe('test-file');
  });
});

describe('getCollectionFilesByEntry()', () => {
  test('returns matching files for file/singleton collection', () => {
    const entry = {
      slug: 'test-entry',
      subPath: '',
      locales: {
        en: {
          path: 'content/test.md',
          slug: 'test-entry',
          content: {},
        },
      },
      i18n: { defaultLocale: 'en' },
      id: 'test-id',
    };

    const matchingFile = {
      name: 'matching-file',
      file: 'test.md',
      fields: [],
      _file: { fullPath: 'content/test.md' },
      _i18n: { defaultLocale: 'en' },
    };

    const nonMatchingFile = {
      name: 'non-matching-file',
      file: 'other.md',
      fields: [],
      _file: { fullPath: 'content/other.md' },
      _i18n: { defaultLocale: 'en' },
    };

    const collection = {
      name: 'test-collection',
      _type: 'file',
      _i18n: { defaultLocale: 'en' },
      _fileMap: {
        'matching-file': matchingFile,
        'non-matching-file': nonMatchingFile,
      },
    };

    const result = getCollectionFilesByEntry(
      /** @type {any} */ (collection),
      /** @type {any} */ (entry),
    );

    expect(result).toHaveLength(1);
    expect(result[0]).toBe(matchingFile);
  });

  test('returns empty array for entry collection', () => {
    const entry = {
      slug: 'test-entry',
      subPath: '',
      locales: {
        en: {
          path: 'content/test.md',
          slug: 'test-entry',
          content: {},
        },
      },
      i18n: { defaultLocale: 'en' },
      id: 'test-id',
    };

    const collection = {
      name: 'entry-collection',
      _type: 'entry',
      folder: 'posts',
    };

    const result = getCollectionFilesByEntry(
      /** @type {any} */ (collection),
      /** @type {any} */ (entry),
    );

    expect(result).toHaveLength(0);
  });

  test('matches a file by any locale’s path of the entry', () => {
    // Only the French file exists
    const entry = {
      slug: 'about',
      subPath: '',
      locales: { fr: { path: 'content/about.fr.md', slug: 'about', content: {} } },
      id: 'about-id',
    };

    const _i18n = { defaultLocale: 'en', omitDefaultLocaleFromFilePath: false };

    const aboutFile = {
      name: 'about',
      file: '/content/about.{{locale}}.md',
      fields: [],
      _file: { fullPath: 'content/about.en.md' },
      _i18n,
    };

    const contactFile = {
      name: 'contact',
      file: 'content/contact.{{locale}}.md',
      fields: [],
      _file: { fullPath: 'content/contact.en.md' },
      _i18n,
    };

    const collection = {
      name: 'pages',
      _type: 'file',
      _i18n,
      _fileMap: { about: aboutFile, contact: contactFile },
    };

    expect(
      getCollectionFilesByEntry(/** @type {any} */ (collection), /** @type {any} */ (entry)),
    ).toEqual([aboutFile]);
  });

  test('returns empty array when no files match', () => {
    const entry = {
      slug: 'test-entry',
      subPath: '',
      locales: {
        en: {
          path: 'content/test.md',
          slug: 'test-entry',
          content: {},
        },
      },
      i18n: { defaultLocale: 'en' },
      id: 'test-id',
    };

    const nonMatchingFile = {
      name: 'non-matching-file',
      file: 'other.md',
      fields: [],
      _file: { fullPath: 'content/other.md' },
      _i18n: { defaultLocale: 'en' },
    };

    const collection = {
      name: 'test-collection',
      _type: 'file',
      _i18n: { defaultLocale: 'en' },
      _fileMap: {
        'non-matching-file': nonMatchingFile,
      },
    };

    const result = getCollectionFilesByEntry(
      /** @type {any} */ (collection),
      /** @type {any} */ (entry),
    );

    expect(result).toHaveLength(0);
  });
});

describe('getCollectionFileEntry()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('returns entry that matches collection and file name', () => {
    const mockEntry = {
      slug: 'test-entry',
      locales: {
        en: {
          path: 'content/test.md',
          slug: 'test-entry',
          content: {},
        },
      },
      i18n: { defaultLocale: 'en' },
      id: 'test-id',
    };

    allEntryFolders.current = [
      {
        collectionName: 'test-collection',
        fileName: 'test-file',
        filePathMap: { en: 'content/test.md' },
      },
    ];
    vi.mocked(findEntryByPaths).mockReturnValue(/** @type {any} */ (mockEntry));

    const result = getCollectionFileEntry('test-collection', 'test-file');

    // The entry is looked up through the path index
    expect(findEntryByPaths).toHaveBeenCalledExactlyOnceWith(['content/test.md']);
    expect(result).toBe(mockEntry);
  });

  test('returns undefined when no entry matches', () => {
    // Folder found but no entry has a file at its path
    allEntryFolders.current = [
      {
        collectionName: 'test-collection',
        fileName: 'test-file',
        filePathMap: { en: 'content/test.md' },
      },
    ];
    vi.mocked(findEntryByPaths).mockReturnValue(undefined);

    const result = getCollectionFileEntry('test-collection', 'test-file');

    expect(result).toBeUndefined();
  });

  test('returns undefined when collection name does not match', () => {
    // No folder matching 'test-collection'
    allEntryFolders.current = [
      {
        collectionName: 'different-collection',
        fileName: 'test-file',
        filePathMap: { en: 'content/test.md' },
      },
    ];

    const result = getCollectionFileEntry('test-collection', 'test-file');

    expect(result).toBeUndefined();
  });
});

describe('getCollectionFileIndex()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('returns index for singleton collection file', () => {
    const mockSingletons = [
      {
        name: 'about',
        file: 'about.md',
        fields: [{ name: 'title', widget: 'string' }],
      },
      {
        name: 'contact',
        file: 'contact.md',
        fields: [{ name: 'title', widget: 'string' }],
      },
    ];

    cmsConfig.current = /** @type {any} */ ({
      collections: [],
      singletons: mockSingletons,
    });

    const result = getCollectionFileIndex('_singletons', 'contact');

    expect(result).toBe(1);
  });

  test('returns -1 for singleton collection when singletons is not array', () => {
    cmsConfig.current = /** @type {any} */ ({
      collections: [],
      singletons: null,
    });

    const result = getCollectionFileIndex('_singletons', 'contact');

    expect(result).toBe(-1);
  });

  test('returns index for regular collection file', () => {
    const mockCollection = {
      name: 'test-collection',
      files: [
        { name: 'file1', file: 'file1.md', fields: [] },
        { name: 'file2', file: 'file2.md', fields: [] },
        { name: 'target-file', file: 'target.md', fields: [] },
      ],
    };

    cmsConfig.current = /** @type {any} */ ({
      collections: [mockCollection],
      singletons: [],
    });
    vi.mocked(getValidCollections).mockReturnValue([mockCollection]);

    const result = getCollectionFileIndex('test-collection', 'target-file');

    expect(result).toBe(2);
  });

  test('returns -1 for non-existent collection', () => {
    cmsConfig.current = /** @type {any} */ ({
      collections: [],
      singletons: [],
    });
    vi.mocked(getValidCollections).mockReturnValue([]);

    const result = getCollectionFileIndex('non-existent-collection', 'test-file');

    expect(result).toBe(-1);
  });

  test('returns -1 for non-existent file in collection', () => {
    const mockCollection = {
      name: 'test-collection',
      files: [
        { name: 'file1', file: 'file1.md', fields: [] },
        { name: 'file2', file: 'file2.md', fields: [] },
      ],
    };

    cmsConfig.current = /** @type {any} */ ({
      collections: [mockCollection],
      singletons: [],
    });
    vi.mocked(getValidCollections).mockReturnValue([mockCollection]);

    const result = getCollectionFileIndex('test-collection', 'non-existent-file');

    expect(result).toBe(-1);
  });

  test('returns -1 when collection name is undefined', () => {
    const result = getCollectionFileIndex(undefined, 'test-file');

    expect(result).toBe(-1);
  });

  test('returns -1 when file name is undefined', () => {
    const result = getCollectionFileIndex('test-collection', undefined);

    expect(result).toBe(-1);
  });

  test('returns -1 when both collection and file names are undefined', () => {
    const result = getCollectionFileIndex(undefined, undefined);

    expect(result).toBe(-1);
  });

  test('returns -1 for entry collection (no files property)', () => {
    const mockCollection = /** @type {any} */ ({
      name: 'entry-collection',
      folder: 'posts',
      // No 'files' property - it's an entry collection
    });

    cmsConfig.current = /** @type {any} */ ({
      collections: [mockCollection],
      singletons: [],
    });
    vi.mocked(getValidCollections).mockReturnValue([mockCollection]);

    const result = getCollectionFileIndex('entry-collection', 'some-file');

    expect(result).toBe(-1);
  });

  test('finds file index in collection when file exists at index 0', () => {
    const mockCollection = {
      name: 'test-collection',
      files: [
        { name: 'first-file', file: 'first.md', fields: [] },
        { name: 'second-file', file: 'second.md', fields: [] },
      ],
    };

    cmsConfig.current = /** @type {any} */ ({
      collections: [mockCollection],
      singletons: [],
    });
    vi.mocked(getValidCollections).mockReturnValue([/** @type {any} */ (mockCollection)]);

    const result = getCollectionFileIndex('test-collection', 'first-file');

    expect(result).toBe(0);
  });

  test('handles file collection when findIndex returns -1', () => {
    const mockCollection = {
      name: 'test-collection',
      files: [{ name: 'file1', file: 'file1.md', fields: [] }],
    };

    cmsConfig.current = /** @type {any} */ ({
      collections: [mockCollection],
      singletons: [],
    });
    vi.mocked(getValidCollections).mockReturnValue([/** @type {any} */ (mockCollection)]);

    const result = getCollectionFileIndex('test-collection', 'nonexistent');

    expect(result).toBe(-1);
  });
});
