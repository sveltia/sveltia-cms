// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/services/common/template', () => ({
  fillTemplate: vi.fn((template) => template),
}));

vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  getIndexFile: vi.fn(),
}));

vi.mock('$lib/services/contents/i18n', () => ({
  getLocalePath: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/predicates', () => ({
  isEntryCollection: vi.fn(
    (collection) => typeof collection?.folder === 'string' && !Array.isArray(collection?.files),
  ),
  isArrayFileCollection: vi.fn((collection) => !!collection?._file?.arrayFile),
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
}));

vi.mock('$lib/services/contents/draft/slugs', async (importOriginal) => ({
  ...(await importOriginal()),
  getEntryDateTimeParts: vi.fn(() => ({ year: '2020' })),
}));

vi.mock('$lib/services/workflow', () => ({
  mergeUnpublishedEntries: vi.fn((entries) => entries),
  unpublishedEntries: { current: [] },
}));

// Import the module once the mocks above are in place. Importing it here rather than in each test
// keeps the first, slow load of its module graph out of the test timeout
const {
  buildCustomEntryPath,
  createEntryPath,
  getKeptSubPath,
  getMoveDestination,
  keepsOriginalPath,
} = await import('./entry-path.js');

describe('contents/draft/save/entry-path', () => {
  let mockFillTemplate;
  let mockGetIndexFile;
  let mockGetLocalePath;

  beforeEach(async () => {
    vi.clearAllMocks();

    const { fillTemplate } = await import('$lib/services/common/template');
    const { getIndexFile } = await import('$lib/services/contents/collection/entries/index-file');
    const { getLocalePath } = await import('$lib/services/contents/i18n');

    mockFillTemplate = fillTemplate;
    mockGetIndexFile = getIndexFile;
    mockGetLocalePath = getLocalePath;

    mockFillTemplate.mockImplementation((template) => template);
    mockGetIndexFile.mockReturnValue(undefined);
    mockGetLocalePath.mockImplementation(({ path }) => path);
  });

  describe('createEntryPath', () => {
    it('should create path for file collection', async () => {
      const draft = {
        collection: {
          _i18n: {
            defaultLocale: 'en',
            structure: 'single_file',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
        },
        collectionFile: {
          file: 'about.md',
          _i18n: {
            defaultLocale: 'en',
            structure: 'single_file',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
        },
        originalEntry: undefined,
        currentValues: {},
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'about' });

      expect(mockGetLocalePath).toHaveBeenCalledWith({
        _i18n: draft.collectionFile._i18n,
        locale: 'en',
        path: 'about.md',
      });
      expect(result).toBeDefined();
    });

    it('should return the file path for a collection storing the entries in one file', () => {
      const _i18n = {
        defaultLocale: 'en',
        structure: 'single_file',
        omitDefaultLocaleFromFilePath: false,
        omitDefaultLocaleFromPreviewPath: false,
      };

      const draft = {
        collection: {
          file: 'data/members.json',
          _file: { arrayFile: true, fullPath: 'data/members.json' },
          _i18n,
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: {},
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'jane' })).toBe('data/members.json');
      expect(createEntryPath({ draft, locale: 'fr', slug: 'jane' })).toBe('data/members.json');
      expect(mockGetLocalePath).not.toHaveBeenCalled();
    });

    it('should return existing path when slug matches original entry', async () => {
      const draft = {
        collection: {
          _i18n: {
            defaultLocale: 'en',
            structure: 'single_file',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
        },
        collectionFile: undefined,
        originalEntry: {
          locales: {
            en: { slug: 'test-post', path: 'posts/test-post.md' },
          },
        },
        currentValues: {},
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'test-post' });

      expect(result).toBe('posts/test-post.md');
    });

    it('should create path for single_file structure', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'single_file',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('posts/my-post.md');
    });

    it('should create path for multiple_folders structure', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_folders',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('posts/en/my-post.md');
    });

    it('should create path with the locale placeholder in the collection folder', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_folders',
            omitDefaultLocaleFromFilePath: true,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'content/{{locale}}/posts',
            subPath: '{{slug}}/index',
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {}, fr: {} },
        isIndexFile: false,
      };

      mockFillTemplate.mockImplementation((template, { currentSlug }) =>
        template.replace('{{slug}}', currentSlug),
      );

      expect(createEntryPath({ draft, locale: 'fr', slug: 'my-post' })).toBe(
        'content/fr/posts/my-post/index.md',
      );
      // The default locale is omitted from the path
      expect(createEntryPath({ draft, locale: 'en', slug: 'my-post' })).toBe(
        'content/posts/my-post/index.md',
      );
    });

    it('should create the index file path with the locale placeholder in the collection folder', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_folders',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'content/{{locale}}/posts',
            subPath: '{{year}}/{{slug}}/index',
            extension: 'md',
          },
          index_file: true,
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {}, fr: {} },
        isIndexFile: true,
      };

      mockGetIndexFile.mockReturnValue({ name: '_index' });

      // The index file sits right under the locale’s collection folder
      expect(createEntryPath({ draft, locale: 'fr', slug: '_index' })).toBe(
        'content/fr/posts/_index.md',
      );
    });

    it('should create path for multiple_root_folders structure', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_root_folders',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('en/posts/my-post.md');
    });

    it('should create path for multiple_files structure', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_files',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('posts/my-post.en.md');
    });

    it('should omit default locale from filename when configured', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_files',
            omitDefaultLocaleFromFilePath: true,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('posts/my-post.md');

      const resultJa = createEntryPath({ draft, locale: 'ja', slug: 'my-post' });

      expect(resultJa).toBe('posts/my-post.ja.md');
    });

    it('should handle entry collections path with subPath', async () => {
      mockFillTemplate.mockImplementation((template) => {
        if (template === '{{year}}/{{slug}}') {
          return '2024/my-post';
        }

        return template;
      });

      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'single_file',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: '{{year}}/{{slug}}',
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: { year: '2024' } },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(mockFillTemplate).toHaveBeenCalledWith(
        '{{year}}/{{slug}}',
        expect.objectContaining({
          collection: draft.collection,
          locale: 'en',
          currentSlug: 'my-post',
          dateTimeParts: { year: '2020' },
        }),
      );
      expect(result).toBe('posts/2024/my-post.md');
    });

    it('should fill the subPath with the random values shared by every call and locale', async () => {
      const { getRandomValues } = await import('$lib/services/contents/draft/slugs');

      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_files',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: '{{uuid_short}}/index',
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {}, fr: {} },
        isIndexFile: false,
      };

      createEntryPath({ draft, locale: 'en', slug: 'my-post' });
      createEntryPath({ draft, locale: 'fr', slug: 'my-post' });

      const [[, enOptions], [, frOptions]] = mockFillTemplate.mock.calls;

      // The non-default locale is filled as the default locale, whose values are used, so that the
      // random values are looked up with the same keys
      expect(enOptions.locale).toBe('en');
      expect(frOptions.locale).toBe('en');
      expect(enOptions.randomValues).toBe(getRandomValues(draft));
      expect(frOptions.randomValues).toBe(getRandomValues(draft));
    });

    it('should handle index file', async () => {
      mockGetIndexFile.mockReturnValue({ name: 'index.md' });

      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'single_file',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: true,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(mockGetIndexFile).toHaveBeenCalledWith(draft.collection);
      expect(result).toBe('posts/index.md');
    });

    it('should use the index file’s own extension', async () => {
      mockGetIndexFile.mockReturnValue({ name: 'posts' });

      const _file = {
        basePath: 'posts',
        subPath: '{{slug}}/index',
        extension: 'md',
      };

      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'single_file',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: { ..._file, indexFile: { ..._file, extension: 'json', format: 'json' } },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: true,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'posts' })).toBe('posts/posts.json');

      // An entry keeps the collection’s extension
      mockFillTemplate.mockImplementation((template, { currentSlug }) =>
        template.replace('{{slug}}', currentSlug),
      );

      expect(
        createEntryPath({ draft: { ...draft, isIndexFile: false }, locale: 'en', slug: 'hello' }),
      ).toBe('posts/hello/index.md');
    });

    it('should use fallback to single_file structure if unknown', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'unknown_structure',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: 'posts',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('posts/my-post.md');
    });

    it('should strip leading slash when basePath is empty for single_file structure', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'single_file',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: '',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('my-post.md');
    });

    it('should strip leading slash when basePath is empty for multiple_folders structure', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_folders',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: '',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('en/my-post.md');
    });

    it('should strip leading slash when basePath is empty for multiple_files structure', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_files',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: '',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('my-post.en.md');
    });

    it('should strip leading slash when basePath is empty for multiple_root_folders structure', async () => {
      const draft = {
        collection: {
          _type: 'entry',
          _i18n: {
            defaultLocale: 'en',
            structure: 'multiple_root_folders',
            omitDefaultLocaleFromFilePath: false,
            omitDefaultLocaleFromPreviewPath: false,
          },
          _file: {
            basePath: '',
            subPath: undefined,
            extension: 'md',
          },
        },
        collectionFile: undefined,
        originalEntry: undefined,
        currentValues: { en: {} },
        isIndexFile: false,
      };

      const result = createEntryPath({ draft, locale: 'en', slug: 'my-post' });

      expect(result).toBe('en/my-post.md');
    });
  });

  describe('createEntryPath for a locale enabled later', () => {
    /**
     * Create a draft of an existing entry stored with the `{{year}}/{{slug}}` path, whose English
     * file was saved in 2023, while the template now fills the year with 2026.
     * @param {object} args Arguments.
     * @param {string} args.structure I18n structure.
     * @param {boolean} [args.omitDefaultLocale] Whether to omit the default locale from the path.
     * @param {string} args.enPath English file path.
     * @param {RegExp} args.fullPathRegEx Regular expression matching the entry paths.
     * @returns {any} Entry draft.
     */
    const createDraft = ({ structure, omitDefaultLocale = false, enPath, fullPathRegEx }) => ({
      collection: {
        _type: 'entry',
        _i18n: {
          defaultLocale: 'en',
          structure,
          omitDefaultLocaleFromFilePath: omitDefaultLocale,
          omitDefaultLocaleFromPreviewPath: false,
        },
        _file: {
          basePath: 'content/posts',
          subPath: '{{year}}/{{slug}}',
          extension: 'md',
          fullPathRegEx,
        },
      },
      collectionFile: undefined,
      originalEntry: {
        id: 'posts/2023/hello',
        slug: 'hello',
        subPath: '2023/hello',
        locales: { en: { slug: 'hello', path: enPath, content: {} } },
      },
      currentValues: { en: {}, fr: {} },
      isIndexFile: false,
    });

    beforeEach(() => {
      mockFillTemplate.mockImplementation((template, { currentSlug }) =>
        template.replace('{{year}}', '2026').replace('{{slug}}', currentSlug),
      );
    });

    it('should put the file alongside the entry’s other files with `multiple_files`', () => {
      const draft = createDraft({
        structure: 'multiple_files',
        enPath: 'content/posts/2023/hello.en.md',
        fullPathRegEx: /^content\/posts\/(?<subPath>[^/]+?\/[^/]+?)\.(?<locale>en|fr)\.md$/,
      });

      expect(createEntryPath({ draft, locale: 'en', slug: 'hello' })).toBe(
        'content/posts/2023/hello.en.md',
      );
      expect(createEntryPath({ draft, locale: 'fr', slug: 'hello' })).toBe(
        'content/posts/2023/hello.fr.md',
      );
      expect(mockFillTemplate).not.toHaveBeenCalled();
    });

    it('should put the file alongside the entry’s other files with `multiple_folders`', () => {
      const draft = createDraft({
        structure: 'multiple_folders',
        omitDefaultLocale: true,
        enPath: 'content/posts/2023/hello.md',
        fullPathRegEx: /^content\/posts\/(?:(?<locale>fr)\/)?(?<subPath>[^/]+?\/[^/]+?)\.md$/,
      });

      expect(createEntryPath({ draft, locale: 'fr', slug: 'hello' })).toBe(
        'content/posts/fr/2023/hello.md',
      );
      expect(mockFillTemplate).not.toHaveBeenCalled();
    });

    it('should fill the template again for every locale of a renamed entry', () => {
      const draft = createDraft({
        structure: 'multiple_files',
        enPath: 'content/posts/2023/hello.en.md',
        fullPathRegEx: /^content\/posts\/(?<subPath>[^/]+?\/[^/]+?)\.(?<locale>en|fr)\.md$/,
      });

      expect(createEntryPath({ draft, locale: 'en', slug: 'world' })).toBe(
        'content/posts/2026/world.en.md',
      );
      expect(createEntryPath({ draft, locale: 'fr', slug: 'world' })).toBe(
        'content/posts/2026/world.fr.md',
      );
    });
  });

  describe('getKeptSubPath', () => {
    const fullPathRegEx = /^posts\/(?<subPath>[^/]+?)\.(?<locale>en|fr)\.md$/;

    it('should return the sub path of the entry’s file with the same slug', () => {
      const draft = {
        originalEntry: {
          locales: {
            en: { slug: 'hello', path: 'posts/hello.en.md' },
            de: { slug: 'hallo', path: 'posts/hallo.de.md' },
          },
        },
      };

      expect(getKeptSubPath({ draft, slug: 'hello', fullPathRegEx })).toBe('hello');
      expect(getKeptSubPath({ draft, slug: 'world', fullPathRegEx })).toBeUndefined();
    });

    it('should return `undefined` for a new entry', () => {
      expect(
        getKeptSubPath({ draft: { originalEntry: undefined }, slug: 'hello', fullPathRegEx }),
      ).toBeUndefined();
    });

    it('should skip a file the collection’s entry paths don’t match', () => {
      const draft = {
        originalEntry: {
          locales: {
            en: { slug: 'hello', path: 'elsewhere/hello.en.md' },
            fr: { slug: 'hello', path: 'posts/hello.fr.md' },
          },
        },
      };

      expect(getKeptSubPath({ draft, slug: 'hello', fullPathRegEx })).toBe('hello');
      expect(getKeptSubPath({ draft, slug: 'hello', fullPathRegEx: /^posts\// })).toBeUndefined();
    });
  });

  describe('buildCustomEntryPath', () => {
    /** Collection whose slugs aren’t localized. */
    const collection = {
      _type: 'entry',
      _i18n: { defaultLocale: 'en', i18nEnabled: true, structureMap: {} },
    };

    it('should use the configured index file name', async () => {
      const result = buildCustomEntryPath({
        draft: { collection, originalEntry: undefined, currentPath: '/docs/guides/' },
        slug: 'my-post',
        indexFileName: '_index',
        locale: 'en',
      });

      expect(result).toBe('docs/guides/_index');
    });

    it('should keep the file name of an existing entry unless its slug has been edited', async () => {
      const args = {
        draft: {
          collection,
          originalEntry: { subPath: 'docs/my-post', locales: {} },
          originalSlugs: { _: 'docs/my-post' },
          currentPath: 'guides',
        },
        indexFileName: undefined,
        locale: 'en',
      };

      expect(buildCustomEntryPath({ ...args, slug: 'docs/my-post' })).toBe('guides/my-post');
      expect(buildCustomEntryPath({ ...args, slug: 'docs/renamed' })).toBe('guides/renamed');
    });

    it('should use the slug for a new entry', async () => {
      const result = buildCustomEntryPath({
        draft: { collection, originalEntry: undefined, currentPath: 'guides' },
        slug: 'my-post',
        indexFileName: undefined,
        locale: 'en',
      });

      expect(result).toBe('guides/my-post');
    });

    it('should place the entry in the collection folder when the path is empty', async () => {
      const result = buildCustomEntryPath({
        draft: { collection, originalEntry: undefined, currentPath: undefined },
        slug: 'my-post',
        indexFileName: undefined,
        locale: 'en',
      });

      expect(result).toBe('my-post');
    });
  });

  describe('createEntryPath with the path editor', () => {
    /**
     * Create an entry collection with the `meta.path` option enabled.
     * @returns {any} Collection.
     */
    const createCollection = () => ({
      _type: 'entry',
      name: 'pages',
      folder: 'content/pages',
      nested: {},
      meta: { path: { index_file: '_index' } },
      _i18n: {
        defaultLocale: 'en',
        structure: 'single_file',
        i18nEnabled: true,
        structureMap: { i18nSingleFile: true },
        omitDefaultLocaleFromFilePath: false,
        omitDefaultLocaleFromPreviewPath: false,
      },
      _file: { basePath: 'content/pages', subPath: undefined, extension: 'md' },
    });

    it('should give a new entry a folder of its own within the chosen folder', async () => {
      const draft = {
        collection: createCollection(),
        collectionFile: undefined,
        isNew: true,
        originalEntry: undefined,
        currentValues: { en: {} },
        originalPath: 'docs/guides',
        currentPath: 'docs/guides',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'my-post' })).toBe(
        'content/pages/docs/guides/my-post/_index.md',
      );
    });

    it('should give a new entry a folder of its own at the collection root', async () => {
      const draft = {
        collection: createCollection(),
        collectionFile: undefined,
        isNew: true,
        originalEntry: undefined,
        currentValues: { en: {} },
        originalPath: '',
        currentPath: '',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'my-post' })).toBe(
        'content/pages/my-post/_index.md',
      );
    });

    it('should keep an existing entry’s folder as the one the editor points at', async () => {
      const draft = {
        collection: createCollection(),
        collectionFile: undefined,
        isNew: false,
        originalEntry: {
          subPath: 'docs/_index',
          locales: { en: { slug: 'docs/_index', path: 'content/pages/docs/_index.md' } },
        },
        currentValues: { en: {} },
        originalPath: 'docs',
        currentPath: 'docs/guides',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'docs/_index' })).toBe(
        'content/pages/docs/guides/_index.md',
      );
    });

    it('should keep each entry’s own file name without the subfolders mode', async () => {
      // @see https://github.com/decaporg/decap-cms/issues/7606
      const collection = createCollection();

      collection.nested = { subfolders: false };

      const draft = {
        collection,
        collectionFile: undefined,
        isNew: true,
        originalEntry: undefined,
        currentValues: { en: {} },
        currentPath: 'docs/guides',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'my-post' })).toBe(
        'content/pages/docs/guides/my-post.md',
      );
    });

    it('should fall back to the collection path template when the folder is blank', async () => {
      // @see https://github.com/decaporg/decap-cms/issues/7094
      const { fillTemplate } = await import('$lib/services/common/template');

      vi.mocked(fillTemplate).mockReturnValue('my-post/_index');

      const collection = createCollection();

      // Without a shared file name, a blank folder hands the path back to the collection options
      collection.meta = { path: {} };
      collection._file.subPath = '{{slug}}/_index';

      const draft = {
        collection,
        collectionFile: undefined,
        isNew: true,
        originalEntry: undefined,
        currentValues: { en: {} },
        originalPath: '',
        currentPath: '',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'my-post' })).toBe(
        'content/pages/my-post/_index.md',
      );
    });

    it('should fall back to the slug when the folder is blank and no path is configured', async () => {
      const collection = createCollection();

      collection.meta = { path: {} };

      const draft = {
        collection,
        collectionFile: undefined,
        isNew: true,
        originalEntry: undefined,
        currentValues: { en: {} },
        originalPath: '',
        currentPath: '',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'my-post' })).toBe(
        'content/pages/my-post.md',
      );
    });

    it('should move an entry up to the collection folder when the folder is cleared', async () => {
      const draft = {
        collection: createCollection(),
        collectionFile: undefined,
        isNew: false,
        originalEntry: {
          subPath: 'docs/_index',
          locales: { en: { slug: 'docs/_index', path: 'content/pages/docs/_index.md' } },
        },
        currentValues: { en: {} },
        originalPath: 'docs',
        currentPath: '',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'docs/_index' })).toBe(
        'content/pages/_index.md',
      );
    });

    it('should move an existing entry even though the slug is unchanged', async () => {
      const draft = {
        collection: createCollection(),
        collectionFile: undefined,
        isNew: false,
        originalEntry: {
          subPath: 'docs/_index',
          locales: { en: { slug: 'docs/_index', path: 'content/pages/docs/_index.md' } },
        },
        currentValues: { en: {} },
        currentPath: 'guides',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'docs/_index' })).toBe(
        'content/pages/guides/_index.md',
      );
    });
  });

  describe('keepsOriginalPath', () => {
    const collection = {
      _type: 'entry',
      name: 'pages',
      folder: 'content/pages',
      nested: {},
      meta: { path: { index_file: '_index' } },
      _i18n: { defaultLocale: 'en', i18nEnabled: true, structureMap: {} },
    };

    const originalEntry = {
      subPath: 'docs/_index',
      locales: { en: { slug: 'docs/_index', path: 'content/pages/docs/_index.md' } },
    };

    it('should be false for a new entry', async () => {
      expect(
        keepsOriginalPath({
          draft: { collection, isNew: true, originalEntry: undefined, currentPath: 'docs' },
          locale: 'en',
          slug: 'docs/_index',
        }),
      ).toBe(false);
    });

    it('should be false when the slug has changed', async () => {
      expect(
        keepsOriginalPath({
          draft: { collection, originalEntry, originalPath: 'docs', currentPath: 'docs' },
          locale: 'en',
          slug: 'guides/_index',
        }),
      ).toBe(false);
    });

    it('should be false when the folder has changed', async () => {
      expect(
        keepsOriginalPath({
          draft: { collection, originalEntry, originalPath: 'docs', currentPath: 'guides' },
          locale: 'en',
          slug: 'docs/_index',
        }),
      ).toBe(false);
    });

    it('should be true when neither the slug nor the folder has changed', async () => {
      expect(
        keepsOriginalPath({
          draft: { collection, originalEntry, originalPath: 'docs', currentPath: '/docs/' },
          locale: 'en',
          slug: 'docs/_index',
        }),
      ).toBe(true);
    });

    it('should be false when a folder is chosen where none was recorded', async () => {
      expect(
        keepsOriginalPath({
          draft: { collection, originalEntry, originalPath: undefined, currentPath: 'docs' },
          locale: 'en',
          slug: 'docs/_index',
        }),
      ).toBe(false);
    });

    it('should be true for an unchanged slug without the path editor', async () => {
      expect(
        keepsOriginalPath({
          draft: { collection, originalEntry, originalPath: undefined, currentPath: undefined },
          locale: 'en',
          slug: 'docs/_index',
        }),
      ).toBe(true);
    });
  });

  describe('createEntryPath with localized folders', () => {
    // @see https://github.com/sveltia/sveltia-cms/issues/962

    /**
     * Create a collection of nested entries with localized slugs and the path editor enabled.
     * @param {object} [overrides] Property overrides.
     * @returns {any} Collection.
     */
    const createCollection = (overrides = {}) => ({
      _type: 'entry',
      name: 'pages',
      folder: 'content/pages',
      slug: '{{title | localize}}',
      nested: {},
      meta: { path: { index_file: '_index' } },
      _i18n: {
        defaultLocale: 'en',
        structure: 'multiple_folders',
        i18nEnabled: true,
        structureMap: {},
        omitDefaultLocaleFromFilePath: false,
        omitDefaultLocaleFromPreviewPath: false,
      },
      _file: { basePath: 'content/pages', subPath: undefined, extension: 'md' },
      ...overrides,
    });

    /**
     * Create an entry stored at the given sub path in each locale.
     * @param {string} id Entry ID.
     * @param {Record<string, string>} subPaths Sub path per locale.
     * @returns {any} Entry.
     */
    const entry = (id, subPaths) => ({
      id,
      slug: subPaths.en,
      subPath: subPaths.en,
      locales: Object.fromEntries(
        Object.entries(subPaths).map(([locale, subPath]) => [
          locale,
          { slug: subPath, path: `content/pages/${locale}/${subPath}.md`, content: {} },
        ]),
      ),
    });

    beforeEach(async () => {
      const { getEntriesByCollection } = await import('$lib/services/contents/collection/entries');

      getEntriesByCollection.mockReturnValue([
        entry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        entry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' }),
      ]);
    });

    it('should file a new entry below the localized folder chain', async () => {
      const draft = {
        collection: createCollection(),
        isNew: true,
        currentValues: { en: {}, fr: {} },
        originalPath: 'about/team',
        currentPath: 'about/team',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'history' })).toBe(
        'content/pages/en/about/team/history/_index.md',
      );
      expect(createEntryPath({ draft, locale: 'fr', slug: 'histoire' })).toBe(
        'content/pages/fr/a-propos/equipe/histoire/_index.md',
      );
    });

    it('should leave an untouched entry where it is in every locale', async () => {
      const draft = {
        collection: createCollection(),
        isNew: false,
        originalEntry: entry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' }),
        currentValues: { en: {}, fr: {} },
        originalPath: 'about/team',
        currentPath: 'about/team',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'about/team/_index' })).toBe(
        'content/pages/en/about/team/_index.md',
      );
      expect(createEntryPath({ draft, locale: 'fr', slug: 'a-propos/equipe/_index' })).toBe(
        'content/pages/fr/a-propos/equipe/_index.md',
      );
    });

    it('should move an existing entry along with its localized folder', async () => {
      const draft = {
        collection: createCollection(),
        isNew: false,
        originalEntry: entry('3', { en: 'products/team/_index', fr: 'produits/equipe/_index' }),
        currentValues: { en: {}, fr: {} },
        originalPath: 'products/team',
        currentPath: 'about/team',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'products/team/_index' })).toBe(
        'content/pages/en/about/team/_index.md',
      );
      expect(createEntryPath({ draft, locale: 'fr', slug: 'produits/equipe/_index' })).toBe(
        'content/pages/fr/a-propos/equipe/_index.md',
      );
    });

    it('should rename the folder in one locale only', async () => {
      const draft = {
        collection: createCollection(),
        isNew: false,
        originalEntry: entry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' }),
        currentValues: { en: {}, fr: {} },
        originalPath: 'about/team',
        currentPath: 'about/team',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'about/team/_index' })).toBe(
        'content/pages/en/about/team/_index.md',
      );
      expect(createEntryPath({ draft, locale: 'fr', slug: 'a-propos/notre-equipe/_index' })).toBe(
        'content/pages/fr/a-propos/notre-equipe/_index.md',
      );
    });

    it('should name the folder after a bare slug for a locale that has just been enabled', async () => {
      const draft = {
        collection: createCollection(),
        isNew: false,
        originalEntry: entry('2', { en: 'about/team/_index' }),
        currentValues: { en: {}, fr: {} },
        originalPath: 'about/team',
        currentPath: 'about/team',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'fr', slug: 'equipe' })).toBe(
        'content/pages/fr/a-propos/equipe/_index.md',
      );
    });

    it('should keep the localized file name without the subfolders mode', async () => {
      const collection = createCollection({ nested: { subfolders: false } });

      const draft = {
        collection,
        isNew: false,
        originalEntry: entry('4', { en: 'about/history', fr: 'a-propos/histoire' }),
        currentValues: { en: {}, fr: {} },
        originalPath: 'about',
        currentPath: 'about/team',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'about/history' })).toBe(
        'content/pages/en/about/team/history.md',
      );
      expect(createEntryPath({ draft, locale: 'fr', slug: 'a-propos/histoire' })).toBe(
        'content/pages/fr/a-propos/equipe/histoire.md',
      );
    });

    it('should use the localized slug for a new locale without the subfolders mode', async () => {
      const collection = createCollection({ nested: { subfolders: false } });

      const draft = {
        collection,
        isNew: false,
        originalEntry: entry('4', { en: 'about/history' }),
        currentValues: { en: {}, fr: {} },
        originalPath: 'about',
        currentPath: 'about/team',
        isIndexFile: false,
      };

      expect(createEntryPath({ draft, locale: 'fr', slug: 'histoire' })).toBe(
        'content/pages/fr/a-propos/equipe/histoire.md',
      );
    });
  });

  describe('createEntryPath with a `path` template in a nested collection', () => {
    /**
     * Create a collection of nested entries with the path editor and a `path` template.
     * @param {string | undefined} template Normalized `path` option.
     * @param {object} [overrides] Property overrides.
     * @returns {any} Collection.
     */
    const createCollection = (template, overrides = {}) => ({
      _type: 'entry',
      name: 'pages',
      folder: 'content/pages',
      nested: {},
      meta: { path: { index_file: 'index' } },
      _i18n: {
        defaultLocale: 'en',
        structure: 'single_file',
        i18nEnabled: false,
        structureMap: { i18nSingleFile: true },
        omitDefaultLocaleFromFilePath: false,
        omitDefaultLocaleFromPreviewPath: false,
      },
      _file: { basePath: 'content/pages', subPath: template, extension: 'md' },
      ...overrides,
    });

    /**
     * Create a draft of a new entry.
     * @param {any} collection Collection.
     * @param {string} currentPath Chosen parent folder.
     * @returns {any} Draft.
     */
    const createDraft = (collection, currentPath) => ({
      collection,
      isNew: true,
      originalEntry: undefined,
      currentValues: { en: {} },
      originalPath: currentPath,
      currentPath,
      isIndexFile: false,
    });

    beforeEach(() => {
      mockFillTemplate.mockImplementation((template, { currentSlug, dateTimeParts }) =>
        template.replaceAll('{{year}}', dateTimeParts.year).replaceAll('{{slug}}', currentSlug),
      );
    });

    it.each([
      ['{{year}}-{{slug}}/index', '', 'content/pages/2020-hello/index.md'],
      ['{{year}}-{{slug}}/index', '2077', 'content/pages/2077/2020-hello/index.md'],
      ['{{year}}/{{year}}-{{slug}}/index', '', 'content/pages/2020/2020-hello/index.md'],
      ['{{year}}/{{year}}-{{slug}}/index', '2020', 'content/pages/2020/2020-hello/index.md'],
      ['{{year}}/{{slug}}/index', '2077', 'content/pages/2020/hello/index.md'],
      ['{{year}}/{{slug}}/index', 'docs/2077', 'content/pages/docs/2020/hello/index.md'],
    ])('should fill %s within the folder “%s”', (template, currentPath, expected) => {
      const draft = createDraft(createCollection(template), currentPath);

      expect(createEntryPath({ draft, locale: 'en', slug: 'hello' })).toBe(expected);
    });

    it('should keep a folder picked by hand as is', () => {
      const draft = {
        ...createDraft(createCollection('{{year}}/{{slug}}/index'), '2077'),
        pathPicked: true,
      };

      expect(createEntryPath({ draft, locale: 'en', slug: 'hello' })).toBe(
        'content/pages/2077/2020/hello/index.md',
      );
    });

    it('should keep the same random values between the save and the duplicate check', () => {
      const draft = createDraft(createCollection('{{year}}-{{slug}}/index'), 'docs');

      createEntryPath({ draft, locale: 'en', slug: 'hello' });
      buildCustomEntryPath({ draft, slug: 'hello', indexFileName: 'index', locale: 'en' });

      const [[, first], [, second]] = mockFillTemplate.mock.calls;

      expect(second.randomValues).toBe(first.randomValues);
      expect(second.locale).toBe('en');
    });

    it.each([
      ['{{slug}}/_index', '_index', 'content/pages/docs/hello/_index.md'],
      [undefined, 'index', 'content/pages/docs/hello/index.md'],
      ['{{year}}-{{slug}}/other', 'index', 'content/pages/docs/hello/index.md'],
      ['{{year}}-{{slug}}', 'index', 'content/pages/docs/hello/index.md'],
      ['index', 'index', 'content/pages/docs/hello/index.md'],
    ])('should lay out %s with the index file %s', (template, indexFile, expected) => {
      const collection = createCollection(template, { meta: { path: { index_file: indexFile } } });
      const draft = createDraft(collection, 'docs');

      expect(createEntryPath({ draft, locale: 'en', slug: 'hello' })).toBe(expected);
    });

    it('should not rename or relocate an existing entry that is only being moved', () => {
      const draft = {
        ...createDraft(createCollection('{{year}}-{{slug}}/index'), 'guides'),
        isNew: false,
        originalEntry: { subPath: 'docs/hello/index', locales: {} },
        currentPath: 'guides/hello',
      };

      expect(
        buildCustomEntryPath({
          draft,
          slug: 'docs/hello/index',
          indexFileName: 'index',
          locale: 'en',
        }),
      ).toBe('guides/hello/index');
      expect(mockFillTemplate).not.toHaveBeenCalled();
    });

    describe('with localized slugs', () => {
      /**
       * Create a collection with localized slugs.
       * @param {string | undefined} template Normalized `path` option.
       * @returns {any} Collection.
       */
      const createLocalizedCollection = (template) =>
        createCollection(template, {
          slug: '{{title | localize}}',
          _i18n: { defaultLocale: 'en', i18nEnabled: true, structureMap: {} },
        });

      /**
       * Build the French sub path of an existing entry.
       * @param {string | undefined} template Normalized `path` option.
       * @param {string} slug French slug.
       * @returns {string} Sub path.
       */
      const build = (template, slug) =>
        buildCustomEntryPath({
          draft: {
            collection: createLocalizedCollection(template),
            isNew: false,
            originalEntry: { subPath: 'docs/hello/index', locales: {} },
            currentValues: { en: {} },
            currentPath: 'docs/hello',
          },
          slug,
          indexFileName: 'index',
          locale: 'fr',
        });

      it('should name a newly enabled locale’s folder after the template', () => {
        expect(build('{{year}}/{{year}}-{{slug}}/index', 'bonjour')).toBe(
          'docs/2020-bonjour/index',
        );
      });

      it('should name the folder after the slug without a usable template', () => {
        expect(build(undefined, 'bonjour')).toBe('docs/bonjour/index');
      });

      it('should fall back to the slug if the template’s folder comes out empty', () => {
        mockFillTemplate.mockReturnValue('index');

        expect(build('{{year}}-{{slug}}/index', 'bonjour')).toBe('docs/bonjour/index');
      });

      it('should keep an existing localized folder', () => {
        expect(build('{{year}}-{{slug}}/index', 'docs/salut/index')).toBe('docs/salut/index');
        expect(mockFillTemplate).not.toHaveBeenCalled();
      });

      it('should trim the browsed folder before localizing it', async () => {
        const { getEntriesByCollection } =
          await import('$lib/services/contents/collection/entries');

        vi.mocked(getEntriesByCollection).mockReturnValueOnce([
          { subPath: 'docs/index', locales: { fr: { slug: 'documents/index' } } },
        ]);

        const draft = createDraft(
          createLocalizedCollection('{{year}}/{{slug}}/index'),
          'docs/2077',
        );

        expect(
          buildCustomEntryPath({ draft, slug: 'bonjour', indexFileName: 'index', locale: 'fr' }),
        ).toBe('documents/2020/bonjour/index');
      });

      it('should localize a folder the template adds', async () => {
        const { getEntriesByCollection } =
          await import('$lib/services/contents/collection/entries');

        vi.mocked(getEntriesByCollection).mockReturnValueOnce([
          { subPath: 'docs/news/index', locales: { fr: { slug: 'docs/actualites/index' } } },
        ]);

        const draft = createDraft(createLocalizedCollection('news/{{slug}}/index'), 'docs/news');

        expect(
          buildCustomEntryPath({ draft, slug: 'bonjour', indexFileName: 'index', locale: 'fr' }),
        ).toBe('docs/actualites/bonjour/index');
      });

      it('should fill the template for a new entry with the locale’s slug', () => {
        const draft = createDraft(createLocalizedCollection('{{year}}-{{slug}}/index'), '');

        expect(
          buildCustomEntryPath({ draft, slug: 'bonjour', indexFileName: 'index', locale: 'fr' }),
        ).toBe('2020-bonjour/index');
      });
    });
  });

  describe('getMoveDestination', () => {
    /**
     * Move an entry in `2077/hello` to the given folder.
     * @param {string | undefined} template Normalized `path` option.
     * @param {string} dirPath Picked folder.
     * @returns {string} Folder to hold the entry’s own folder.
     */
    const move = (template, dirPath) =>
      getMoveDestination({
        draft: {
          collection: {
            _type: 'entry',
            name: 'pages',
            folder: 'content/pages',
            nested: {},
            meta: { path: { index_file: 'index' } },
            _i18n: { defaultLocale: 'en' },
            _file: { subPath: template },
          },
          originalEntry: { subPath: '2077/hello/index' },
          currentValues: { en: {} },
        },
        dirPath,
        ownFolderName: 'hello',
      });

    it('should return the picked folder without a usable template', () => {
      expect(move(undefined, '')).toBe('');
      expect(mockFillTemplate).not.toHaveBeenCalled();
    });

    it('should add the folders of the template, filled with the folder name as the slug', () => {
      mockFillTemplate.mockReturnValue('2020/hello/index');

      expect(move('{{year}}/{{slug}}/index', '')).toBe('2077');
      expect(mockFillTemplate).toHaveBeenCalledWith(
        '{{year}}/{{slug}}/index',
        expect.objectContaining({ currentSlug: 'hello' }),
      );
    });
  });
});
