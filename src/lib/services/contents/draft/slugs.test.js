// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TEMPLATE_TAG_REPLACE_REGEX } from '$lib/services/common/template/constants';
import { cmsConfig } from '$lib/services/config';
import {
  getEntriesByCollection,
  getEntriesInCollectionFolder,
} from '$lib/services/contents/collection/entries';
import { createValueMap } from '$lib/services/contents/draft/create/versioned-map.svelte';
import * as conditionModule from '$lib/services/contents/fields/condition';
import { getCompanionEntries, getUnpublishedEntriesByCollection } from '$lib/services/workflow';

import {
  getCanonicalSlug,
  getChosenDirPath,
  getEntryDateTimeParts,
  getFillSlugOptions,
  getLocalizedSlug,
  getLocalizedSlugs,
  getNextSlugNumber,
  getRandomValues,
  getSlugDirPath,
  getSlugs,
  getSlugTemplate,
  isSlugAutoNumbered,
  resolveBlobURLs,
} from './slugs';

vi.mock('$lib/services/common/template', () => ({
  fillTemplate: vi.fn((template, options) => {
    // Simple mock implementation that replaces {{field}} with content[field]
    if (template === '{{slug}}') {
      return options.currentSlug || options.content?._slug || '';
    }

    return template.replace(
      TEMPLATE_TAG_REPLACE_REGEX,
      (match, field) => options.content?.[field] || '',
    );
  }),
}));

vi.mock('$lib/services/contents/collection/entries', async (importOriginal) => ({
  ...(await importOriginal()),
  getEntriesByCollection: vi.fn(() => []),
  getEntriesInCollectionFolder: vi.fn(() => []),
}));

vi.mock('$lib/services/workflow', async (importOriginal) => {
  /** @type {import('vitest').Mock<(name: string) => any[]>} */
  const companionEntries = vi.fn(() => []);
  /** @type {import('vitest').Mock<(name: string) => any[]>} */
  const unpublishedEntriesByCollection = vi.fn(() => []);

  return {
    ...(await importOriginal()),
    getCompanionEntries: companionEntries,
    getUnpublishedEntriesByCollection: unpublishedEntriesByCollection,
    // Mirror the real helper so the tests can drive it through the two it combines
    getPullRequestEntries: vi.fn((/** @type {string} */ name) => [
      ...unpublishedEntriesByCollection(name),
      ...companionEntries(name),
    ]),
  };
});

vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  getIndexFile: vi.fn(() => ({ name: 'index' })),
}));

describe('draft/slugs', () => {
  describe('resolveBlobURLs', () => {
    it('should replace blob URLs with file names without extension', () => {
      const valueMap = {
        title: 'My Photo',
        image: 'blob:http://localhost:5173/abc-123',
      };

      const files = {
        'blob:http://localhost:5173/abc-123': {
          file: new File([], '202407_IMG_0023.jpg'),
        },
      };

      const result = resolveBlobURLs(valueMap, files);

      expect(result).toEqual({
        title: 'My Photo',
        image: '202407_IMG_0023',
      });
    });

    it('should not modify non-blob values', () => {
      const valueMap = {
        title: 'My Post',
        body: 'Some content',
        count: 42,
      };

      const result = resolveBlobURLs(valueMap, {});

      expect(result).toEqual(valueMap);
    });

    it('should not modify blob URLs not in the files map', () => {
      const valueMap = {
        image: 'blob:http://localhost:5173/unknown',
      };

      const result = resolveBlobURLs(valueMap, {});

      expect(result).toEqual({ image: 'blob:http://localhost:5173/unknown' });
    });

    it('should handle files with multiple dots in the name', () => {
      const blobURL = 'blob:http://localhost:5173/xyz';

      const result = resolveBlobURLs(
        { file: blobURL },
        { [blobURL]: { file: new File([], 'my.archive.tar.gz') } },
      );

      expect(result.file).toBe('my.archive.tar');
    });

    it('should handle files without extension', () => {
      const blobURL = 'blob:http://localhost:5173/xyz';

      const result = resolveBlobURLs(
        { file: blobURL },
        { [blobURL]: { file: new File([], 'README') } },
      );

      expect(result.file).toBe('README');
    });

    it('should not mutate the original value map', () => {
      const blobURL = 'blob:http://localhost:5173/abc';
      const valueMap = { image: blobURL };
      const files = { [blobURL]: { file: new File([], 'photo.jpg') } };

      resolveBlobURLs(valueMap, files);

      expect(valueMap.image).toBe(blobURL);
    });
  });

  describe('getRandomValues', () => {
    it('should keep the random values of each draft', () => {
      const draft = {};
      const randomValues = getRandomValues(draft);

      randomValues.set('en:uuid', 'abc');

      expect(getRandomValues(draft)).toBe(randomValues);
      expect(getRandomValues(draft).get('en:uuid')).toBe('abc');
      expect(getRandomValues({})).not.toBe(randomValues);
    });
  });

  describe('getSlugTemplate', () => {
    /**
     * Create an entry draft.
     * @param {object} [overrides] Property overrides.
     * @returns {any} Draft.
     */
    const createDraft = (overrides = {}) => ({
      collection: { _type: 'entry', slug: { template: '{{title}}', editable: true } },
      currentSlugs: { en: '' },
      slugEditor: { en: true },
      ...overrides,
    });

    it('should return an empty string for a file collection', () => {
      expect(
        getSlugTemplate({ draft: createDraft({ collection: { _type: 'file' } }), locale: 'en' }),
      ).toBe('');
    });

    it('should return the template while the slug editor is empty', () => {
      expect(getSlugTemplate({ draft: createDraft(), locale: 'en' })).toBe('{{title}}');
      expect(
        getSlugTemplate({ draft: createDraft({ currentSlugs: { en: '  ' } }), locale: 'en' }),
      ).toBe('{{title}}');
      expect(getSlugTemplate({ draft: createDraft({ currentSlugs: {} }), locale: 'en' })).toBe(
        '{{title}}',
      );
    });

    it('should let a filled-in slug editor take over from the template', () => {
      expect(
        getSlugTemplate({ draft: createDraft({ currentSlugs: { en: 'my-slug' } }), locale: 'en' }),
      ).toBe('{{fields._slug}}');
      expect(
        getSlugTemplate({ draft: createDraft({ currentSlugs: { _: 'my-slug' } }), locale: 'en' }),
      ).toBe('{{fields._slug}}');
    });

    it('should ignore a filled-in slug editor to get the slug the template fills', () => {
      expect(
        getSlugTemplate({
          draft: createDraft({ currentSlugs: { en: 'my-slug' } }),
          locale: 'en',
          templateOnly: true,
        }),
      ).toBe('{{title}}');
    });

    it('should ignore the slug value when the slug editor is not shown', () => {
      expect(
        getSlugTemplate({
          draft: createDraft({ currentSlugs: { en: 'my-slug' }, slugEditor: { en: false } }),
          locale: 'en',
        }),
      ).toBe('{{title}}');
    });

    it('should take the slug from the slug editor when it’s required', () => {
      const collection = { _type: 'entry', slug: { editable: true } };

      expect(getSlugTemplate({ draft: createDraft({ collection }), locale: 'en' })).toBe(
        '{{fields._slug}}',
      );
      expect(
        getSlugTemplate({
          draft: createDraft({ collection, currentSlugs: { en: 'my-slug' } }),
          locale: 'en',
          templateOnly: true,
        }),
      ).toBe('{{fields._slug}}');
    });

    it('should return the default template without the slug option', () => {
      expect(
        getSlugTemplate({
          draft: createDraft({ collection: { _type: 'entry', identifier_field: 'name' } }),
          locale: 'en',
        }),
      ).toBe('{{name}}');
    });
  });

  describe('getEntryDateTimeParts', () => {
    /**
     * Create a draft of a new post.
     * @param {object} args Arguments.
     * @param {any[]} args.fields Fields.
     * @param {Record<string, any>} [args.currentValues] Values.
     * @param {any} [args.collectionFile] Collection file.
     * @returns {any} Draft.
     */
    const createDraft = ({ fields, currentValues = {}, collectionFile = undefined }) => ({
      collection: { name: 'posts', _type: 'entry', fields, _i18n: { defaultLocale: 'en' } },
      collectionFile,
      currentValues,
    });

    it('should read the first DateTime field named like an entry date', () => {
      ['date', 'publishDate', 'publish_date'].forEach((name) => {
        const draft = createDraft({
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'updated', widget: 'datetime' },
            { name, widget: 'datetime' },
            { name: 'date', widget: 'datetime' },
          ],
          currentValues: {
            en: { updated: '2025-05-05T05:05:05Z', [name]: '2020-01-02T03:04:05Z' },
            ja: { [name]: '2021-01-01T00:00:00Z' },
          },
        });

        expect(getEntryDateTimeParts(draft)).toEqual(
          expect.objectContaining({
            year: '2020',
            month: '01',
            day: '02',
            hour: '03',
            minute: '04',
            second: '05',
          }),
        );
      });
    });

    it('should return undefined without an entry date to read', () => {
      // No field named like an entry date
      expect(
        getEntryDateTimeParts(
          createDraft({
            fields: [{ name: 'updated', widget: 'datetime' }],
            currentValues: { en: { updated: '2020-01-02T03:04:05Z' } },
          }),
        ),
      ).toBeUndefined();
      // Not a DateTime field
      expect(
        getEntryDateTimeParts(
          createDraft({
            fields: [{ name: 'date', widget: 'string' }],
            currentValues: { en: { date: '2020-01-02T03:04:05Z' } },
          }),
        ),
      ).toBeUndefined();
      // Empty
      expect(
        getEntryDateTimeParts(
          createDraft({
            fields: [{ name: 'date', widget: 'datetime' }],
            currentValues: { en: { date: '' } },
          }),
        ),
      ).toBeUndefined();
      // No values in the default locale
      expect(
        getEntryDateTimeParts(createDraft({ fields: [{ name: 'date', widget: 'datetime' }] })),
      ).toBeUndefined();
      // A collection file without fields
      expect(
        getEntryDateTimeParts(
          createDraft({
            fields: [{ name: 'date', widget: 'datetime' }],
            currentValues: { en: { date: '2020-01-02T03:04:05Z' } },
            collectionFile: { name: 'about', _i18n: { defaultLocale: 'en' } },
          }),
        ),
      ).toBeUndefined();
    });

    it('should keep the date of a date-only field', () => {
      const draft = createDraft({
        fields: [{ name: 'date', widget: 'datetime', time_format: false }],
        currentValues: { en: { date: '2020-01-02' } },
      });

      expect(getEntryDateTimeParts(draft)).toEqual(
        expect.objectContaining({ year: '2020', month: '01', day: '02', hour: '00' }),
      );
    });

    it('should read a date/time in the browser’s time zone with the `local` slug option', () => {
      const { TZ } = process.env;

      const draft = createDraft({
        fields: [{ name: 'date', widget: 'datetime' }],
        currentValues: { en: { date: '2020-01-02T03:04:05Z' } },
      });

      process.env.TZ = 'America/New_York';

      try {
        expect(getEntryDateTimeParts(draft)).toEqual(
          expect.objectContaining({ year: '2020', month: '01', day: '02', hour: '03' }),
        );

        cmsConfig.current = { slug: { timezone: 'local' } };

        expect(getEntryDateTimeParts(draft)).toEqual(
          expect.objectContaining({ year: '2020', month: '01', day: '01', hour: '22' }),
        );
      } finally {
        cmsConfig.current = undefined;
        process.env.TZ = TZ;
      }
    });
  });

  describe('getFillSlugOptions', () => {
    it('should return fill options for entry collection', () => {
      const draft = {
        collection: {
          name: 'posts',
          _type: 'entry',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: { en: 'my-post' },
        slugEditor: {},
        currentValues: { en: { title: 'My Post', body: 'Content' } },
        files: {},
        isIndexFile: false,
      };

      const result = getFillSlugOptions({ draft });

      expect(result).toEqual({
        collection: draft.collection,
        content: {
          title: 'My Post',
          body: 'Content',
          _slug: 'my-post',
        },
        locale: 'en',
        isIndexFile: false,
        randomValues: getRandomValues(draft),
      });
    });

    it('should use _ slug when locale slug not available', () => {
      const draft = {
        collection: {
          name: 'posts',
          _type: 'entry',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: { _: 'default-slug' },
        slugEditor: {},
        currentValues: { en: { title: 'My Post' } },
        files: {},
        isIndexFile: false,
      };

      const result = getFillSlugOptions({ draft });

      expect(result.content._slug).toBe('default-slug');
    });

    it('should handle file collection', () => {
      const draft = {
        collection: {
          name: 'settings',
          _type: 'file',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: {
          name: 'config',
          _i18n: { defaultLocale: 'en' },
        },
        currentSlugs: {},
        slugEditor: {},
        currentValues: { en: { title: 'Config' } },
        files: {},
        isIndexFile: false,
      };

      const result = getFillSlugOptions({ draft });

      expect(result.collection).toEqual(draft.collection);
    });

    it('should handle index file', () => {
      const draft = {
        collection: {
          name: 'posts',
          _type: 'entry',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: { en: 'index' },
        slugEditor: {},
        currentValues: { en: { title: 'Index' } },
        files: {},
        isIndexFile: true,
      };

      const result = getFillSlugOptions({ draft });

      expect(result.isIndexFile).toBe(true);
    });

    it('should resolve blob URLs to file names in content', () => {
      const blobURL = 'blob:http://localhost:5173/abc-123';

      const draft = {
        collection: {
          name: 'photos',
          _type: 'entry',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: { en: { title: 'My Photo', image: blobURL } },
        files: { [blobURL]: { file: new File([], '202407_IMG_0023.jpg') } },
        isIndexFile: false,
      };

      const result = getFillSlugOptions({ draft });

      expect(result.content.image).toBe('202407_IMG_0023');
      expect(result.content.title).toBe('My Photo');
    });

    it('should fill date/time tags with the entry’s date', () => {
      const draft = {
        collection: {
          name: 'posts',
          _type: 'entry',
          fields: [{ name: 'date', widget: 'datetime' }],
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: { en: { date: '2020-01-02T03:04:05Z' } },
        files: {},
        isIndexFile: false,
      };

      expect(getFillSlugOptions({ draft }).dateTimeParts).toEqual(
        expect.objectContaining({ year: '2020', month: '01', day: '02' }),
      );
    });
  });

  describe('getSlugs', () => {
    it('should return index file name for index files', () => {
      const draft = {
        isNew: false,
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title}}',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        fileName: undefined,
        currentSlugs: { en: 'my-post' },
        slugEditor: {},
        files: {},
        isIndexFile: true,
      };

      const result = getSlugs({ draft });

      expect(result.defaultLocaleSlug).toBe('index');
      expect(result.localizedSlugs).toBeUndefined();
      expect(result.canonicalSlug).toBeUndefined();
    });

    it('should return fileName for file collection', () => {
      const draft = {
        isNew: false,
        collection: {
          _type: 'file',
          _i18n: {
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: {
          name: 'config',
          _i18n: {
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        fileName: 'config',
        currentSlugs: {},
        slugEditor: {},
        currentValues: { en: {} },
        currentLocales: { en: true },
        files: {},
        isIndexFile: false,
      };

      const result = getSlugs({ draft });

      expect(result.defaultLocaleSlug).toBe('config');
    });

    it('should use currentSlugs for existing entry', () => {
      const draft = {
        isNew: false,
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title}}',
          _i18n: {
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        fileName: undefined,
        currentSlugs: { en: 'my-existing-post' },
        slugEditor: {},
        currentValues: { en: { title: 'My Existing Post' } },
        currentLocales: { en: true },
        files: {},
        isIndexFile: false,
      };

      const result = getSlugs({ draft });

      expect(result.defaultLocaleSlug).toBe('my-existing-post');
    });

    it('should use _ slug for existing entry when locale slug not available', () => {
      const draft = {
        isNew: false,
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title}}',
          _i18n: {
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        fileName: undefined,
        currentSlugs: { _: 'default-post' },
        slugEditor: {},
        currentValues: { en: { title: 'Default Post' } },
        currentLocales: { en: true },
        files: {},
        isIndexFile: false,
      };

      const result = getSlugs({ draft });

      expect(result.defaultLocaleSlug).toBe('default-post');
    });

    it('should generate slug for new entry', async () => {
      const { fillTemplate } = await import('$lib/services/common/template');

      vi.mocked(fillTemplate).mockReturnValue('my-new-post');

      const draft = {
        isNew: true,
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title}}',
          _i18n: {
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        fileName: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: { en: { title: 'My New Post' } },
        currentLocales: { en: true },
        files: {},
        isIndexFile: false,
      };

      const result = getSlugs({ draft });

      expect(result.defaultLocaleSlug).toBe('my-new-post');
      expect(fillTemplate).toHaveBeenCalled();
    });

    it('should use default identifier_field when not specified', async () => {
      const { fillTemplate } = await import('$lib/services/common/template');

      vi.mocked(fillTemplate).mockReturnValue('default-title-slug');

      const draft = {
        isNew: true,
        collection: {
          _type: 'entry',
          // No identifier_field specified
          _i18n: {
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        fileName: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: { en: { title: 'Default Title' } },
        currentLocales: { en: true },
        files: {},
        isIndexFile: false,
      };

      const result = getSlugs({ draft });

      expect(result.defaultLocaleSlug).toBe('default-title-slug');
    });

    it('should handle canonical slug generation', async () => {
      const { fillTemplate } = await import('$lib/services/common/template');

      vi.mocked(fillTemplate).mockImplementation((template, options) => {
        if (template === '{{title | localize}}') {
          return 'my-post';
        }

        if (template === '{{slug}}') {
          return options.currentSlug || 'my-post';
        }

        return 'my-post';
      });

      const draft = {
        isNew: true,
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title | localize}}', // Need localize modifier for canonical slug
          _i18n: {
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        fileName: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: { en: { title: 'My Post' } },
        currentLocales: { en: true },
        files: {},
        isIndexFile: false,
      };

      const result = getSlugs({ draft });

      expect(result.canonicalSlug).toBeDefined();
      expect(result.localizedSlugs).toBeDefined();
    });

    it('should resolve blob URL to file name when image field is used as slug', async () => {
      const { fillTemplate } = await import('$lib/services/common/template');
      const blobURL = 'blob:http://localhost:5173/c970906f-9389-47dd-88fb-8f0bd7fbbbcd';

      vi.mocked(fillTemplate).mockImplementation((_template, options) => options.content?.image);

      const draft = {
        isNew: true,
        collection: {
          _type: 'entry',
          identifier_field: 'image',
          slug: '{{image}}',
          _i18n: {
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        fileName: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: { en: { title: 'My Photo', image: blobURL } },
        currentLocales: { en: true },
        files: { [blobURL]: { file: new File([], '202407_IMG_0023.jpg') } },
        isIndexFile: false,
      };

      const result = getSlugs({ draft });

      expect(result.defaultLocaleSlug).toBe('202407_IMG_0023');
      expect(fillTemplate).toHaveBeenCalledWith(
        '{{image}}',
        expect.objectContaining({
          content: expect.objectContaining({ image: '202407_IMG_0023' }),
        }),
      );
    });
  });

  describe('getSlugDirPath', () => {
    const collection = {
      _type: 'entry',
      folder: 'content/pages',
      fields: [],
      nested: { depth: 5 },
      meta: { path: {} },
      _i18n: { defaultLocale: 'en', structureMap: {} },
    };

    it('should return the folder chosen for a new entry named after its slug', () => {
      expect(getSlugDirPath({ collection, isNew: true, currentPath: '/docs/' })).toBe('docs');
      // Clearing the folder of a duplicated entry moves it up to the collection folder
      expect(
        getSlugDirPath({ collection, isNew: true, originalPath: 'docs', currentPath: '' }),
      ).toBe('');
    });

    it('should return `undefined` when the slug isn’t compared within a folder', () => {
      expect(getSlugDirPath({ collection, isNew: false, currentPath: 'docs' })).toBeUndefined();
      expect(getSlugDirPath({ collection, isNew: true, currentPath: '' })).toBeUndefined();
      expect(getSlugDirPath({ collection, isNew: true })).toBeUndefined();
      // Every entry shares one file name, so the entry gets a folder of its own
      expect(
        getSlugDirPath({
          collection: { ...collection, meta: { path: { index_file: 'index' } } },
          isNew: true,
          currentPath: 'docs',
        }),
      ).toBeUndefined();
    });

    it('should be passed to the template for a new entry’s slug', async () => {
      const { fillTemplate } = await import('$lib/services/common/template');

      vi.mocked(fillTemplate).mockReturnValue('intro');

      getSlugs({
        draft: {
          isNew: true,
          collection: { ...collection, slug: '{{title}}' },
          currentPath: 'docs',
          currentSlugs: {},
          slugEditor: {},
          currentValues: { en: { title: 'Intro' } },
          currentLocales: { en: true },
          files: {},
        },
      });

      expect(fillTemplate).toHaveBeenCalledWith(
        '{{title}}',
        expect.objectContaining({ dirPath: 'docs' }),
      );
    });

    describe('with localized slugs', () => {
      const localizedCollection = {
        ...collection,
        name: 'pages',
        slug: '{{title | localize}}',
        _i18n: {
          i18nEnabled: true,
          defaultLocale: 'en',
          structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
          canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
        },
      };

      beforeEach(() => {
        // The folder’s entry is stored beside it, and gives its name in each locale
        vi.mocked(getEntriesByCollection).mockReturnValue([
          { subPath: 'docs', locales: { en: { slug: 'docs' }, fr: { slug: 'documents' } } },
        ]);
      });

      it('should return the localized folder for another locale', () => {
        const draft = { collection: localizedCollection, isNew: true, currentPath: 'docs' };

        expect(getSlugDirPath(draft)).toBe('docs');
        expect(getSlugDirPath(draft, 'en')).toBe('docs');
        expect(getSlugDirPath(draft, 'fr')).toBe('documents');
      });

      it('should return the folder for a locale just enabled for an existing entry', () => {
        const draft = {
          collection: localizedCollection,
          isNew: false,
          originalLocales: { en: true, fr: false },
          originalPath: 'docs',
          currentPath: 'docs',
        };

        // The slug of a locale the entry already has is its sub path
        expect(getSlugDirPath(draft, 'en')).toBeUndefined();
        expect(getSlugDirPath(draft)).toBeUndefined();
        expect(getSlugDirPath(draft, 'fr')).toBe('documents');
      });

      it('should give the chosen folder in each locale, which the entry is saved to', () => {
        const draft = { collection: localizedCollection, isNew: false, currentPath: '/docs/' };

        expect(getChosenDirPath(draft)).toBe('docs');
        expect(getChosenDirPath(draft, 'en')).toBe('docs');
        expect(getChosenDirPath(draft, 'fr')).toBe('documents');
        expect(getChosenDirPath({ ...draft, currentPath: undefined }, 'fr')).toBe('');
      });

      it('should pass the map recording numbered slugs to every locale’s template', async () => {
        const { fillTemplate } = await import('$lib/services/common/template');
        const numberedSlugs = new Map();

        vi.mocked(fillTemplate).mockReturnValue('intro');

        getSlugs({
          draft: {
            isNew: true,
            collection: localizedCollection,
            currentPath: 'docs',
            currentSlugs: {},
            slugEditor: {},
            originalLocales: {},
            currentValues: { en: { title: 'Intro' }, fr: { title: 'Introduction' } },
            currentLocales: { en: true, fr: true },
            files: {},
          },
          numberedSlugs,
        });

        expect(fillTemplate).toHaveBeenCalledWith(
          '{{title | localize}}',
          expect.objectContaining({ locale: 'en', numberedSlugs }),
        );
        expect(fillTemplate).toHaveBeenCalledWith(
          '{{title | localize}}',
          expect.objectContaining({ locale: 'fr', numberedSlugs }),
        );
      });

      it('should be passed to the template for each locale’s slug', async () => {
        const { fillTemplate } = await import('$lib/services/common/template');

        vi.mocked(fillTemplate).mockReturnValue('intro');

        getSlugs({
          draft: {
            isNew: true,
            collection: localizedCollection,
            currentPath: 'docs',
            currentSlugs: {},
            slugEditor: {},
            originalLocales: {},
            currentValues: { en: { title: 'Intro' }, fr: { title: 'Introduction' } },
            currentLocales: { en: true, fr: true },
            files: {},
          },
        });

        expect(fillTemplate).toHaveBeenCalledWith(
          '{{title | localize}}',
          expect.objectContaining({ dirPath: 'docs' }),
        );
        expect(fillTemplate).toHaveBeenCalledWith(
          '{{title | localize}}',
          expect.objectContaining({ locale: 'fr', dirPath: 'documents' }),
        );
      });
    });
  });

  describe('getLocalizedSlug (internal)', () => {
    it('should return slug for new entry with localized content', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockReturnValue('mon-article');

      const draft = {
        isNew: true,
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title}}',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'My Article' },
          fr: { title: 'Mon Article' },
        },
        files: {},
        isIndexFile: false,
      };

      const result = getLocalizedSlug({
        draft,
        locale: 'fr',
        localizingKeyPaths: ['title'],
      });

      expect(result).toBe('mon-article');
      expect(fillTemplate).toHaveBeenCalledWith(
        '{{title}}',
        expect.objectContaining({
          locale: 'fr',
        }),
      );
    });

    it('should fill date/time tags with the default locale’s entry date', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      const draft = {
        isNew: true,
        collection: {
          _type: 'entry',
          slug: '{{year}}-{{title}}',
          fields: [{ name: 'date', widget: 'datetime', i18n: true }],
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'My Article', date: '2020-01-02T03:04:05Z' },
          fr: { title: 'Mon Article', date: '2021-01-02T03:04:05Z' },
        },
        originalLocales: {},
        files: {},
        isIndexFile: false,
      };

      getLocalizedSlug({ draft, locale: 'fr', localizingKeyPaths: ['title', 'date'] });

      expect(fillTemplate).toHaveBeenCalledWith(
        '{{year}}-{{title}}',
        expect.objectContaining({
          locale: 'fr',
          dateTimeParts: expect.objectContaining({ year: '2020' }),
        }),
      );
    });

    it('should keep the default locale value of a field missing from the locale', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      const draft = {
        isNew: true,
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: { template: '{{title}}-{{category}}', i18n: true },
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'Hello', category: 'news' },
          // `category` isn’t localized, so it only exists in the default locale
          fr: { title: 'Bonjour' },
        },
        files: {},
        isIndexFile: false,
      };

      getLocalizedSlug({ draft, locale: 'fr', localizingKeyPaths: ['title', 'category'] });

      expect(fillTemplate.mock.lastCall?.[1].content).toEqual({
        title: 'Bonjour',
        category: 'news',
        _slug: undefined,
      });
    });

    it('should return existing slug for existing entry', () => {
      const draft = {
        isNew: false,
        collection: {
          _type: 'entry',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: { fr: 'mon-article-existant' },
        slugEditor: {},
        currentValues: {
          en: { title: 'My Existing Article' },
          fr: { title: 'Mon Article Existant' },
        },
        files: {},
        originalLocales: { en: true, fr: true },
        isIndexFile: false,
      };

      const result = getLocalizedSlug({
        draft,
        locale: 'fr',
        localizingKeyPaths: ['title'],
      });

      expect(result).toBe('mon-article-existant');
    });

    it('should fallback to _ slug when locale slug not available', () => {
      const draft = {
        isNew: false,
        collection: {
          _type: 'entry',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: { _: 'default-slug' },
        slugEditor: {},
        currentValues: {
          en: { title: 'My Article' },
          fr: { title: 'Mon Article' },
        },
        files: {},
        originalLocales: { en: true, fr: true },
        isIndexFile: false,
      };

      const result = getLocalizedSlug({
        draft,
        locale: 'fr',
        localizingKeyPaths: ['title'],
      });

      expect(result).toBe('default-slug');
    });

    it('should generate slug when enabling a new locale for an existing entry', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockReturnValue('nouvel-article');

      const draft = {
        isNew: false,
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title}}',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'New Article' },
          fr: { title: 'Nouvel Article' },
        },
        files: {},
        originalLocales: { en: true }, // fr not in originalLocales — locale being enabled
        isIndexFile: false,
      };

      const result = getLocalizedSlug({
        draft,
        locale: 'fr',
        localizingKeyPaths: ['title'],
      });

      expect(result).toBe('nouvel-article');
      expect(fillTemplate).toHaveBeenCalledWith(
        '{{title}}',
        expect.objectContaining({
          locale: 'fr',
        }),
      );
    });

    it('should handle file type collection (non-entry)', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockReturnValue('some-file-slug');

      const draft = {
        isNew: true,
        collection: {
          _type: 'file',
          _i18n: { defaultLocale: 'en' },
        },
        collectionFile: undefined,
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'Some File' },
          fr: { title: 'Un Fichier' },
        },
        files: {},
        isIndexFile: false,
      };

      const result = getLocalizedSlug({
        draft,
        locale: 'fr',
        localizingKeyPaths: ['title'],
      });

      expect(result).toBe('some-file-slug');
      // For file type, fillTemplate is called with default slug template
      expect(fillTemplate).toHaveBeenCalled();
    });
  });

  describe('getLocalizedSlugs (internal)', () => {
    it('should return undefined for single file i18n', () => {
      const draft = {
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title | localize}}',
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: true },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
      };

      const result = getLocalizedSlugs({ draft, defaultLocaleSlug: 'my-article' });

      expect(result).toBeUndefined();
    });

    it('should return undefined for single_file_default_root i18n', () => {
      const draft = {
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title | localize}}',
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: true },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
      };

      const result = getLocalizedSlugs({ draft, defaultLocaleSlug: 'my-article' });

      expect(result).toBeUndefined();
    });

    it('should return undefined when no localizing key paths', () => {
      const draft = {
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title}}', // No localize modifier
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
      };

      const result = getLocalizedSlugs({ draft, defaultLocaleSlug: 'my-article' });

      expect(result).toBeUndefined();
    });

    it('should return localized slug map when localize modifier present', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockImplementation((template, options) => {
        if (options.locale === 'fr') {
          return 'mon-article';
        }

        return 'my-article';
      });

      const draft = {
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{title | localize}}',
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'My Article' },
          fr: { title: 'Mon Article' },
        },
        files: {},
        isIndexFile: false,
        isNew: true,
      };

      const result = getLocalizedSlugs({ draft, defaultLocaleSlug: 'my-article' });

      expect(result).toEqual({
        en: 'my-article',
        fr: 'mon-article',
      });
    });

    it('should localize field tags with the localize flag among other transformations', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockImplementation((template, options) =>
        options.locale === 'fr' ? 'mon-article' : 'my-article',
      );

      const template =
        '{{title | upper | localize}}-{{fields.summary | localize | lower}}-{{author}}';

      const draft = {
        collection: {
          _type: 'entry',
          slug: template,
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'My Article', summary: 'Summary', author: 'Me' },
          fr: { title: 'Mon Article', summary: 'Résumé', author: 'Moi' },
        },
        files: {},
        isIndexFile: false,
        isNew: true,
      };

      expect(getLocalizedSlugs({ draft, defaultLocaleSlug: 'my-article' })).toEqual({
        en: 'my-article',
        fr: 'mon-article',
      });
      expect(fillTemplate).toHaveBeenLastCalledWith(
        template,
        expect.objectContaining({
          locale: 'fr',
          content: { title: 'Mon Article', summary: 'Résumé', author: 'Me', _slug: undefined },
        }),
      );
    });

    it('should localize every field tag with the i18n option of the slug', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockImplementation((template, options) =>
        options.locale === 'fr' ? 'mon-article' : 'my-article',
      );

      const draft = {
        collection: {
          _type: 'entry',
          slug: {
            template: '{{year}}-{{fields.title | upper}}-{{category}}-{{uuid_short}}',
            i18n: true,
          },
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'My Article', category: 'news', author: 'Me' },
          fr: { title: 'Mon Article', category: 'actualites', author: 'Moi' },
        },
        files: {},
        isIndexFile: false,
        isNew: true,
      };

      const result = getLocalizedSlugs({ draft, defaultLocaleSlug: 'my-article' });

      expect(result).toEqual({ en: 'my-article', fr: 'mon-article' });
      expect(fillTemplate).toHaveBeenLastCalledWith(
        '{{year}}-{{fields.title | upper}}-{{category}}-{{uuid_short}}',
        expect.objectContaining({
          locale: 'fr',
          // Only the field tags are filled with the locale’s own values
          content: { title: 'Mon Article', category: 'actualites', author: 'Me', _slug: undefined },
        }),
      );
    });

    it('should localize the slug editor value with the i18n option of the slug', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockImplementation((template, options) => options.content._slug);

      const draft = {
        collection: {
          _type: 'entry',
          slug: { editable: true, i18n: true },
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
        currentSlugs: { en: 'my-article', fr: 'mon-article' },
        slugEditor: { en: true, fr: true },
        currentValues: { en: {}, fr: {} },
        files: {},
        isIndexFile: false,
        isNew: true,
      };

      expect(getLocalizedSlugs({ draft, defaultLocaleSlug: 'my-article' })).toEqual({
        en: 'my-article',
        fr: 'mon-article',
      });
      expect(fillTemplate).toHaveBeenLastCalledWith(
        '{{fields._slug}}',
        expect.objectContaining({ locale: 'fr' }),
      );
    });

    it('should ignore the filled-in slug editors with the templateOnly option', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockImplementation((template) => template);

      const draft = {
        collection: {
          _type: 'entry',
          slug: { template: '{{title | localize}}' },
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
            canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
        originalLocales: { en: true, fr: true },
        currentSlugs: { en: 'my-article', fr: 'mon-article' },
        slugEditor: { en: true, fr: true },
        currentValues: { en: {}, fr: {} },
        files: {},
        isIndexFile: false,
        isNew: true,
      };

      expect(getSlugs({ draft }).localizedSlugs).toEqual({
        en: '{{fields._slug}}',
        fr: '{{fields._slug}}',
      });
      expect(getSlugs({ draft, templateOnly: true }).localizedSlugs).toEqual({
        en: '{{title | localize}}',
        fr: '{{title | localize}}',
      });
    });

    it('should strip fields. prefix from localizing key paths when using fields. notation', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockImplementation((template, options) => {
        if (options.locale === 'fr') {
          return 'mon-article';
        }

        return 'my-article';
      });

      const draft = {
        collection: {
          _type: 'entry',
          identifier_field: 'title',
          slug: '{{fields.title | localize}}',
          _i18n: {
            defaultLocale: 'en',
            i18nEnabled: true,
            structureMap: { i18nSingleFile: false },
          },
        },
        collectionFile: undefined,
        currentLocales: { en: true, fr: true },
        currentSlugs: {},
        slugEditor: {},
        currentValues: {
          en: { title: 'My Article' },
          fr: { title: 'Mon Article' },
        },
        files: {},
        isIndexFile: false,
        isNew: true,
      };

      const result = getLocalizedSlugs({ draft, defaultLocaleSlug: 'my-article' });

      // Verify localization works correctly — fields. prefix stripped so title key is found
      expect(result).toEqual({
        en: 'my-article',
        fr: 'mon-article',
      });
      expect(fillTemplate).toHaveBeenCalledWith(
        '{{fields.title | localize}}',
        expect.objectContaining({
          locale: 'fr',
          content: expect.objectContaining({ title: 'Mon Article' }),
        }),
      );
    });
  });

  describe('getCanonicalSlug (internal)', () => {
    it('should return undefined when no localized slugs', () => {
      const draft = {
        collection: {
          _i18n: {
            canonicalSlug: { value: '{{slug}}' },
          },
        },
        collectionFile: undefined,
      };

      const result = getCanonicalSlug({
        draft,
        defaultLocaleSlug: 'my-article',
        localizedSlugs: undefined,
        fillSlugOptions: {},
      });

      expect(result).toBeUndefined();
    });

    it('should return default locale slug when template is {{slug}}', () => {
      const draft = {
        collection: {
          _i18n: {
            canonicalSlug: { value: '{{slug}}' },
          },
        },
        collectionFile: undefined,
      };

      const result = getCanonicalSlug({
        draft,
        defaultLocaleSlug: 'my-article',
        localizedSlugs: { en: 'my-article', fr: 'mon-article' },
        fillSlugOptions: {},
      });

      expect(result).toBe('my-article');
    });

    it('should use fillTemplate for custom canonical slug template', async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      fillTemplate.mockReturnValue('custom-canonical-key');

      const draft = {
        collection: {
          _i18n: {
            canonicalSlug: { value: '{{fields.customKey}}' },
          },
        },
        collectionFile: undefined,
      };

      const fillSlugOptions = {
        collection: draft.collection,
        content: { customKey: 'custom-canonical-key' },
        isIndexFile: false,
      };

      const result = getCanonicalSlug({
        draft,
        defaultLocaleSlug: 'my-article',
        localizedSlugs: { en: 'my-article', fr: 'mon-article' },
        fillSlugOptions,
      });

      expect(result).toBe('custom-canonical-key');
      expect(fillTemplate).toHaveBeenCalledWith(
        '{{fields.customKey}}',
        expect.objectContaining({
          currentSlug: 'my-article',
        }),
      );
    });
  });

  describe('auto-increment slugs', () => {
    beforeEach(async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      // A typed-in slug fills the slug editor tag. Earlier tests leave a return value behind
      fillTemplate.mockReset();
      fillTemplate.mockImplementation((_template, { content }) => content._slug);
    });

    /**
     * Create a draft of an entry in a collection whose slug is numbered.
     * @param {object} [options] Draft properties to override.
     * @returns {any} Draft.
     */
    const createDraft = (options = {}) => ({
      isNew: true,
      collectionName: 'posts',
      collection: {
        _type: 'entry',
        name: 'posts',
        slug: { auto_increment: true },
        _i18n: {
          defaultLocale: 'en',
          i18nEnabled: false,
          structureMap: {},
          canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
        },
      },
      collectionFile: undefined,
      fileName: undefined,
      originalLocales: {},
      currentLocales: { en: true },
      currentSlugs: {},
      currentValues: { en: { title: 'Hello' } },
      slugEditor: { en: true },
      files: {},
      isIndexFile: false,
      pendingEntries: [],
      ...options,
    });

    describe('isSlugAutoNumbered', () => {
      it('should be true unless a slug is typed in', () => {
        expect(isSlugAutoNumbered({ draft: createDraft(), locale: 'en' })).toBe(true);
        expect(
          isSlugAutoNumbered({ draft: createDraft({ currentSlugs: { en: ' ' } }), locale: 'en' }),
        ).toBe(true);
        expect(
          isSlugAutoNumbered({ draft: createDraft({ currentSlugs: { en: '9' } }), locale: 'en' }),
        ).toBe(false);
        expect(
          isSlugAutoNumbered({ draft: createDraft({ currentSlugs: { _: '9' } }), locale: 'en' }),
        ).toBe(false);
      });

      it('should ignore a typed-in slug with templateOnly or without the slug editor', () => {
        expect(
          isSlugAutoNumbered({
            draft: createDraft({ currentSlugs: { en: '9' } }),
            locale: 'en',
            templateOnly: true,
          }),
        ).toBe(true);
        expect(
          isSlugAutoNumbered({
            draft: createDraft({ currentSlugs: { en: '9' }, slugEditor: { en: false } }),
            locale: 'en',
          }),
        ).toBe(true);
      });

      it('should be false without the option or outside an entry collection', () => {
        const draft = createDraft();

        expect(
          isSlugAutoNumbered({
            draft: { ...draft, collection: { ...draft.collection, slug: '{{title}}' } },
            locale: 'en',
          }),
        ).toBe(false);
        expect(
          isSlugAutoNumbered({
            draft: { ...draft, collection: { ...draft.collection, _type: 'file' } },
            locale: 'en',
          }),
        ).toBe(false);
      });
    });

    describe('getNextSlugNumber', () => {
      it('should start from 1', () => {
        expect(getNextSlugNumber({ draft: createDraft() })).toBe('1');
        expect(getEntriesInCollectionFolder).toHaveBeenCalledWith('posts');
        expect(getUnpublishedEntriesByCollection).toHaveBeenCalledWith('posts');
      });

      it('should come after the highest numeric slug, ignoring the others', () => {
        vi.mocked(getEntriesInCollectionFolder).mockReturnValueOnce([
          { slug: '3', locales: {} },
          { slug: '12', locales: {} },
          { slug: 'hello', locales: {} },
          { slug: '20-draft', locales: {} },
          { slug: 'docs/15', locales: {} },
        ]);
        vi.mocked(getUnpublishedEntriesByCollection).mockReturnValueOnce([
          { slug: '9', locales: {} },
        ]);

        expect(getNextSlugNumber({ draft: createDraft() })).toBe('16');
      });

      it('should come after the numbers taken in another locale', () => {
        vi.mocked(getEntriesInCollectionFolder).mockReturnValueOnce([
          { slug: '2', locales: { en: { slug: '2' }, fr: { slug: '30' } } },
        ]);

        expect(getNextSlugNumber({ draft: createDraft() })).toBe('31');
      });

      it('should come after the pending entries of the same collection', () => {
        vi.mocked(getEntriesInCollectionFolder).mockReturnValue([{ slug: '3', locales: {} }]);

        const pendingEntries = [
          { collectionName: 'posts', entry: { slug: '4', locales: {} } },
          { collectionName: 'tags', entry: { slug: '50', locales: {} } },
        ];

        expect(getNextSlugNumber({ draft: createDraft({ pendingEntries }) })).toBe('5');
        expect(getNextSlugNumber({ draft: createDraft(), pendingEntries })).toBe('5');
        expect(
          getNextSlugNumber({ draft: createDraft({ pendingEntries }), pendingEntries: [] }),
        ).toBe('4');

        vi.mocked(getEntriesInCollectionFolder).mockReturnValue([]);
      });

      it('should come after the new entries riding along in the pull request of another entry', () => {
        vi.mocked(getEntriesInCollectionFolder).mockReturnValueOnce([{ slug: '3', locales: {} }]);
        vi.mocked(getCompanionEntries).mockReturnValueOnce([{ slug: '4', locales: {} }]);

        expect(getNextSlugNumber({ draft: createDraft() })).toBe('5');
        expect(getCompanionEntries).toHaveBeenCalledWith('posts');
      });

      it('should leave out the file name every nested entry shares', () => {
        const draft = createDraft();

        // Every entry is stored as `index.md` in a folder of its own
        draft.collection = {
          ...draft.collection,
          fields: [],
          nested: {},
          meta: { path: { index_file: 'index' } },
        };

        vi.mocked(getEntriesInCollectionFolder).mockReturnValueOnce([
          { slug: '3/index', locales: { en: { slug: '3/index' } } },
          { slug: 'docs/7/index', locales: {} },
          { slug: 'index', locales: {} },
        ]);

        expect(getNextSlugNumber({ draft })).toBe('8');
      });
    });

    describe('getSlugs', () => {
      it('should number a new entry', () => {
        vi.mocked(getEntriesInCollectionFolder).mockReturnValueOnce([{ slug: '7', locales: {} }]);

        expect(getSlugs({ draft: createDraft() }).defaultLocaleSlug).toBe('8');
      });

      it('should number a new entry after the given pending entries', () => {
        expect(
          getSlugs({
            draft: createDraft(),
            pendingEntries: [{ collectionName: 'posts', entry: { slug: '1', locales: {} } }],
          }).defaultLocaleSlug,
        ).toBe('2');
      });

      it('should use a typed-in slug unless templateOnly is set', () => {
        const draft = createDraft({ currentSlugs: { en: 'custom' } });

        expect(getSlugs({ draft }).defaultLocaleSlug).toBe('custom');
        expect(getSlugs({ draft, templateOnly: true }).defaultLocaleSlug).toBe('1');
      });

      it('should keep the slug of an existing entry', () => {
        const draft = createDraft({ isNew: false, currentSlugs: { en: '4' } });

        expect(getSlugs({ draft }).defaultLocaleSlug).toBe('4');
        expect(getEntriesInCollectionFolder).not.toHaveBeenCalled();
      });

      it('should share the number with the other locales unless a slug is typed in', () => {
        const draft = createDraft({
          collection: {
            _type: 'entry',
            name: 'posts',
            slug: { auto_increment: true, i18n: true },
            _i18n: {
              defaultLocale: 'en',
              i18nEnabled: true,
              structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
              canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            },
          },
          currentLocales: { en: true, fr: true, de: true },
          currentSlugs: { de: 'eins' },
          slugEditor: { en: true, fr: true, de: true },
        });

        expect(getSlugs({ draft })).toEqual({
          defaultLocaleSlug: '1',
          localizedSlugs: { en: '1', fr: '1', de: 'eins' },
          canonicalSlug: '1',
        });
      });

      it('should give a locale enabled for an existing entry the entry’s number', () => {
        const draft = createDraft({
          isNew: false,
          collection: {
            _type: 'entry',
            name: 'posts',
            slug: { auto_increment: true, i18n: true },
            _i18n: {
              defaultLocale: 'en',
              i18nEnabled: true,
              structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
              canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
            },
          },
          originalLocales: { en: true, fr: true },
          currentLocales: { en: true, fr: true, de: true },
          currentSlugs: { en: 'news/4', fr: 'quatre' },
          slugEditor: { en: false, fr: false, de: false },
        });

        expect(getSlugs({ draft }).localizedSlugs).toEqual({
          en: 'news/4',
          fr: 'quatre',
          de: '4',
        });
      });
    });
  });

  describe('with a `condition` option', () => {
    const collection = {
      name: 'posts',
      _type: 'entry',
      identifier_field: 'title',
      slug: '{{title}}',
      _i18n: {
        defaultLocale: 'en',
        structure: 'multiple_files',
        canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
      },
    };

    /**
     * Make a new draft with a hidden field in each locale.
     * @param {(values: Record<string, any>) => Record<string, any>} wrap Function making the value
     * map of a locale.
     * @returns {any} Draft.
     */
    const makeDraft = (wrap) => ({
      collection,
      collectionName: 'posts',
      isNew: true,
      defaultLocale: 'en',
      originalLocales: {},
      currentLocales: { en: true, fr: true, de: true },
      currentSlugs: {},
      slugEditor: {},
      pendingEntries: [],
      files: {},
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'on', widget: 'boolean' },
        { name: 'extra', widget: 'string', condition: { field: 'on', eq: true } },
      ],
      currentValues: Object.fromEntries(
        ['en', 'fr', 'de'].map((locale) => [
          locale,
          wrap({ title: locale, on: false, extra: 'e' }),
        ]),
      ),
    });

    beforeEach(async () => {
      const { fillTemplate } = vi.mocked(await import('$lib/services/common/template'));

      vi.restoreAllMocks();
      // Replace whatever the tests above have left behind
      fillTemplate.mockReset();
      fillTemplate.mockImplementation((template, { content }) =>
        template.replace(TEMPLATE_TAG_REPLACE_REGEX, (_match, tag) => content[tag.split(' ')[0]]),
      );
    });

    it('should work out the visible values of each locale once', () => {
      const draft = makeDraft((values) => createValueMap(values));
      const remove = vi.spyOn(conditionModule, 'removeHiddenValues');

      expect(getSlugs({ draft }).defaultLocaleSlug).toBe('en');
      getSlugs({ draft });

      // Only the default locale is needed, as the slugs aren’t localized
      expect(remove).toHaveBeenCalledTimes(1);
      expect(getFillSlugOptions({ draft }).content.extra).toBeUndefined();

      draft.currentValues.en.on = true;

      expect(getFillSlugOptions({ draft }).content.extra).toBe('e');
      expect(remove).toHaveBeenCalledTimes(2);
    });

    it('should fill the options once for all the localized slugs', () => {
      const draft = makeDraft((values) => createValueMap(values));

      draft.collection = {
        ...collection,
        slug: '{{title | localize}}',
        _i18n: {
          ...collection._i18n,
          i18nEnabled: true,
          structureMap: { i18nMultiFile: true },
        },
      };

      const remove = vi.spyOn(conditionModule, 'removeHiddenValues');

      expect(getSlugs({ draft }).localizedSlugs).toEqual({ en: 'en', fr: 'fr', de: 'de' });
      expect(remove).toHaveBeenCalledTimes(3);
    });

    it('should work with a draft without live value maps', () => {
      const draft = makeDraft((values) => values);

      expect(getSlugs({ draft }).defaultLocaleSlug).toBe('en');
      draft.currentValues.en.title = 'changed';
      expect(getSlugs({ draft }).defaultLocaleSlug).toBe('changed');
    });
  });
});
