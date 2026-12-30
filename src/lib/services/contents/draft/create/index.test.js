// @ts-nocheck
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

// Mock dependencies
vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: undefined },
}));

vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  getIndexFile: vi.fn(),
  isCollectionIndexFile: vi.fn(),
}));

vi.mock('$lib/services/contents/draft', async (importOriginal) => ({
  ...(await importOriginal()),
  revokeDraftFileURLs: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/backup', () => ({
  restoreBackupIfNeeded: vi.fn(),
  cancelRestoreCheck: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/create/proxy.svelte', () => ({
  createProxy: vi.fn((args) => args.target),
}));
vi.mock('$lib/services/contents/draft/create/versioned-map.svelte', () => ({
  createValueMap: vi.fn((target) => target),
}));

vi.mock('$lib/services/contents/draft/create/unique-values', async (importOriginal) => ({
  ...(await importOriginal()),
  fillUuidValues: vi.fn(),
}));

// The actual function, unless a test resolves the fields itself
vi.mock('$lib/services/contents/entry/fields', async (importOriginal) => {
  const actual = await importOriginal();

  return { ...actual, getField: vi.fn(actual.getField) };
});

// `populateDefaultValue` is kept intact because `normalizeContentMap()` relies on it to fill in the
// values missing from an existing entry
vi.mock('$lib/services/contents/draft/defaults', async (importOriginal) => ({
  ...(await importOriginal()),
  getDefaultValues: vi.fn(),
}));

// Import mocked modules once at the top level
const { getIndexFile, isCollectionIndexFile } =
  await import('$lib/services/contents/collection/entries/index-file');

const { revokeDraftFileURLs } = await import('$lib/services/contents/draft');

const { cancelRestoreCheck, restoreBackupIfNeeded } =
  await import('$lib/services/contents/draft/backup');

const { latestDraft } = await import('$lib/services/contents/draft/state.svelte');
const { createProxy } = await import('$lib/services/contents/draft/create/proxy.svelte');
const { createValueMap } = await import('$lib/services/contents/draft/create/versioned-map.svelte');
const { getDefaultValues } = await import('$lib/services/contents/draft/defaults');
const { fillUuidValues } = await import('$lib/services/contents/draft/create/unique-values');
const { getField } = await import('$lib/services/contents/entry/fields');
const { cmsConfig } = await import('$lib/services/config');
const { nestedFilterPath } = await import('$lib/services/contents/collection/nested');

const { createDraft, getInitialSlugs, getOriginalPath, getSlugEditorProp, recreateDraft } =
  await import('.');

/**
 * Fake entry draft state.
 * @type {{ current: any }}
 */
let entryDraft;

describe('contents/draft/create/index', () => {
  describe('getOriginalPath', () => {
    /**
     * Create an entry collection with the `meta.path` option enabled.
     * @param {boolean} [metaPath] Whether the path editor is enabled.
     * @returns {any} Collection.
     */
    const createCollection = (metaPath = true) => ({
      _type: 'entry',
      name: 'pages',
      folder: 'content/pages',
      fields: [],
      nested: {},
      meta: metaPath ? { path: {} } : undefined,
    });

    beforeEach(() => {
      nestedFilterPath.current = '';
    });

    it('should return undefined when the path editor is disabled', () => {
      expect(
        getOriginalPath({ collection: createCollection(false), originalEntry: {} }),
      ).toBeUndefined();
    });

    it('should return the folder of an existing entry', () => {
      expect(
        getOriginalPath({
          collection: createCollection(),
          originalEntry: { subPath: 'docs/guides/_index' },
        }),
      ).toBe('docs/guides');
    });

    it('should use the given initial path for a new entry', () => {
      expect(
        getOriginalPath({
          collection: createCollection(),
          originalEntry: {},
          initialPath: '/docs/guides/',
        }),
      ).toBe('docs/guides');
    });

    it('should fall back to the folder being browsed', () => {
      nestedFilterPath.current = 'docs';

      expect(getOriginalPath({ collection: createCollection(), originalEntry: {} })).toBe('docs');
    });
  });

  describe('getSlugEditorProp', () => {
    const baseI18n = {
      i18nEnabled: true,
      structureMap: {},
      allLocales: ['en', 'ja'],
      defaultLocale: 'en',
    };

    it('should return all false for a non-entry (file) collection', () => {
      const collection = {
        _type: 'file',
        _i18n: baseI18n,
      };

      expect(getSlugEditorProp({ collection, originalSlugs: {} })).toEqual({
        en: false,
        ja: false,
      });
    });

    it('should show the slug editor by default, shared by the locales', () => {
      const collection = {
        _type: 'entry',
        identifier_field: 'title',
        slug: '{{title}}',
        _i18n: baseI18n,
      };

      expect(getSlugEditorProp({ collection, originalSlugs: {} })).toEqual({
        en: true,
        ja: 'readonly',
      });
    });

    it('should show the slug editor for each locale when the template localizes the slug', () => {
      const collection = { _type: 'entry', slug: '{{title | localize}}', _i18n: baseI18n };

      expect(getSlugEditorProp({ collection, originalSlugs: {} })).toEqual({ en: true, ja: true });
    });

    it('should share the slug in a single file, where the slug can’t be localized', () => {
      const collection = {
        _type: 'entry',
        slug: { editable: true, i18n: true },
        _i18n: { ...baseI18n, structureMap: { i18nSingleFile: true } },
      };

      expect(getSlugEditorProp({ collection, originalSlugs: {} })).toEqual({
        en: true,
        ja: 'readonly',
      });
    });

    it('should return all false for the collection’s index file', () => {
      const collection = { _type: 'entry', _i18n: baseI18n };

      expect(getSlugEditorProp({ collection, originalSlugs: {}, isIndexFile: true })).toEqual({
        en: false,
        ja: false,
      });
    });

    it('should follow the editable and i18n options of the object form', () => {
      expect(
        getSlugEditorProp({
          collection: { _type: 'entry', slug: { editable: ['create'] }, _i18n: baseI18n },
          originalSlugs: {},
        }),
      ).toEqual({ en: true, ja: 'readonly' });
      expect(
        getSlugEditorProp({
          collection: { _type: 'entry', slug: { editable: true, i18n: true }, _i18n: baseI18n },
          originalSlugs: {},
        }),
      ).toEqual({ en: true, ja: true });
      expect(
        getSlugEditorProp({
          collection: {
            _type: 'entry',
            slug: { template: '{{title}}', editable: true, i18n: 'duplicate' },
            _i18n: baseI18n,
          },
          originalSlugs: {},
        }),
      ).toEqual({ en: true, ja: 'readonly' });
    });

    it('should return all false when the slug is not editable on creation', () => {
      expect(
        getSlugEditorProp({
          collection: { _type: 'entry', slug: { editable: ['update'] }, _i18n: baseI18n },
          originalSlugs: {},
        }),
      ).toEqual({ en: false, ja: false });
    });

    it('should return false for locales whose slug is already set', () => {
      const collection = {
        _type: 'entry',
        slug: { editable: true },
        _i18n: baseI18n,
      };

      // Both locales have existing slugs → hidden
      expect(
        getSlugEditorProp({ collection, originalSlugs: { en: 'my-post', ja: 'my-post-ja' } }),
      ).toEqual({ en: false, ja: false });
    });

    it('should return true for locales without a slug and false for those with one when localized', () => {
      const collection = {
        _type: 'entry',
        slug: { editable: true, i18n: true },
        _i18n: baseI18n,
      };

      // en already has a slug → hidden; ja does not → editable
      expect(getSlugEditorProp({ collection, originalSlugs: { en: 'my-post' } })).toEqual({
        en: false,
        ja: true,
      });
    });

    it('should use collectionFile i18n when provided', () => {
      const collection = {
        _type: 'entry',
        slug: { editable: true },
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja', 'fr'],
          defaultLocale: 'en',
        },
      };

      const collectionFile = {
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'de'],
          defaultLocale: 'en',
        },
      };

      expect(getSlugEditorProp({ collection, collectionFile, originalSlugs: {} })).toEqual({
        en: true,
        de: 'readonly',
      });
    });

    it('should return false for all locales when originalSlugs has a locale-agnostic slug', () => {
      const collection = {
        _type: 'entry',
        slug: { editable: true },
        _i18n: baseI18n,
      };

      expect(getSlugEditorProp({ collection, originalSlugs: { _: 'my-post' } })).toEqual({
        en: false,
        ja: false,
      });
    });

    it('should return false for all locales when originalSlugs has a locale-agnostic localized slug', () => {
      const collection = {
        _type: 'entry',
        slug: { editable: true, i18n: true },
        _i18n: baseI18n,
      };

      expect(getSlugEditorProp({ collection, originalSlugs: { _: 'my-post' } })).toEqual({
        en: false,
        ja: false,
      });
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();

    entryDraft = { current: undefined };

    // Setup default mocks
    isCollectionIndexFile.mockReturnValue(false);
    getIndexFile.mockReturnValue(undefined);
    createProxy.mockImplementation((args) => args.target);
    getDefaultValues.mockReturnValue({});

    cmsConfig.current = /** @type {any} */ ({ editor: { preview: true } });
  });

  describe('getInitialSlugs', () => {
    it('should give the slug to the default locale and the read-only locales', () => {
      expect(
        getInitialSlugs({
          slugEditor: { en: true, ja: 'readonly', fr: false },
          defaultLocale: 'en',
          initialSlug: 'hello',
        }),
      ).toEqual({ en: 'hello', ja: 'hello' });
      // A localized slug is only given to the default locale
      expect(
        getInitialSlugs({
          slugEditor: { en: true, ja: true },
          defaultLocale: 'en',
          initialSlug: 'hello',
        }),
      ).toEqual({ en: 'hello' });
    });

    it('should ignore the slug where the slug editor isn’t shown', () => {
      expect(
        getInitialSlugs({
          slugEditor: { en: false, ja: false },
          defaultLocale: 'en',
          initialSlug: 'hello',
        }),
      ).toEqual({});
    });

    it('should ignore an empty slug', () => {
      const slugEditor = { en: true };

      expect(getInitialSlugs({ slugEditor, defaultLocale: 'en', initialSlug: undefined })).toEqual(
        {},
      );
      expect(getInitialSlugs({ slugEditor, defaultLocale: 'en', initialSlug: ' ' })).toEqual({});
    });
  });

  describe('createDraft', () => {
    it('should start a new entry with the slug given through the URL', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        slug: { editable: true },
        fields: [{ name: 'title', widget: 'string' }],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en', 'ja'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection, initialSlug: 'my-post' });

      expect(entryDraft.current?.currentSlugs).toEqual({ en: 'my-post', ja: 'my-post' });
      expect(entryDraft.current?.originalSlugs).toEqual({});
    });

    it('should create a new entry draft', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [
          { name: 'title', widget: 'string' },
          { name: 'body', widget: 'markdown' },
        ],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          collectionName: 'posts',
          isNew: true,
          id: expect.any(String),
          canPreview: true,
          canShowSecondPane: true,
          canUseAssistant: true,
          fields: collection.fields,
          originalEntry: undefined,
          defaultLocale: 'en',
          originalLocales: { en: true, ja: false },
          currentLocales: { en: true, ja: false },
          originalSlugs: {},
          currentSlugs: {},
        }),
      );
    });

    it('should fill in the UUIDs of a new entry, but not of an existing one', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [{ name: 'uid', widget: 'uuid' }],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en', 'ja'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      getDefaultValues.mockImplementation(() => ({ uid: '' }));
      createDraft({ entryDraft, collection });

      expect(fillUuidValues).toHaveBeenCalledOnce();
      expect(fillUuidValues).toHaveBeenCalledWith({
        contentMap: entryDraft.current?.originalValues,
        defaultLocale: 'en',
        getFieldArgs: { collectionName: 'posts', fileName: undefined, isIndexFile: false },
      });

      vi.mocked(fillUuidValues).mockClear();
      createDraft({
        entryDraft,
        collection,
        originalEntry: {
          id: 'entry-123',
          slug: 'post',
          locales: { en: { content: { uid: 'x' }, slug: 'post' } },
        },
      });

      expect(fillUuidValues).not.toHaveBeenCalled();
    });

    it('should give a duplicated Hidden field the default locale’s value in every locale', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [
          { name: 'id', widget: 'hidden', default: '{{uuid}}', i18n: 'duplicate' },
          { name: 'ids', widget: 'hidden', i18n: 'sync' },
          { name: 'lang', widget: 'hidden', default: '{{locale}}', i18n: true },
          { name: 'shared', widget: 'hidden' },
          { name: 'title', widget: 'string', i18n: 'duplicate' },
        ],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en', 'ja'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const getFieldImpl = vi.mocked(getField).getMockImplementation();

      onTestFinished(() => {
        vi.mocked(getField).mockImplementation(/** @type {any} */ (getFieldImpl));
      });

      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        collection.fields.find(({ name }) => name === keyPath),
      );

      // The default values of each locale are created separately, so a generated one differs
      getDefaultValues.mockImplementation(({ locale }) => ({
        id: `${locale}-uuid`,
        ids: [`${locale}-uuid`],
        lang: locale,
        ...(locale === 'en' ? { shared: 'value' } : {}),
        title: `${locale}-title`,
      }));

      createDraft({ entryDraft, collection });

      const { originalValues } = entryDraft.current;

      expect(originalValues.ja).toEqual({
        id: 'en-uuid',
        ids: ['en-uuid'],
        lang: 'ja',
        title: 'ja-title',
      });
      // A copy, so the locales don’t share the value
      expect(originalValues.ja.ids).not.toBe(originalValues.en.ids);

      // A new entry may lack the default locale
      createDraft({
        entryDraft,
        collection: { ...collection, _i18n: { ...collection._i18n, initialLocales: ['ja'] } },
      });

      expect(entryDraft.current.originalValues).toEqual({
        ja: { id: 'ja-uuid', ids: ['ja-uuid'], lang: 'ja', title: 'ja-title' },
      });
    });

    it('should create draft for existing entry', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [{ name: 'title', widget: 'string' }],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const originalEntry = {
        id: 'entry-123',
        slug: 'test-post',
        locales: {
          en: {
            content: { title: 'Test Post', translationKey: 'abc123' },
            slug: 'test-post',
          },
          ja: {
            content: { title: 'テスト記事', translationKey: 'abc123' },
            slug: 'test-post',
          },
        },
      };

      createDraft({ entryDraft, collection, originalEntry });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          collectionName: 'posts',
          isNew: false,
          id: 'entry-123',
          originalEntry,
          defaultLocale: 'en',
          originalLocales: { en: true, ja: true },
          currentLocales: { en: true, ja: true },
          originalSlugs: { en: 'test-post', ja: 'test-post' },
          currentSlugs: { en: 'test-post', ja: 'test-post' },
        }),
      );
    });

    it('should fill in the values missing from an existing entry', () => {
      // https://github.com/sveltia/sveltia-cms/issues/395
      // https://github.com/sveltia/sveltia-cms/issues/650
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [
          { name: 'title', widget: 'string' },
          { name: 'chargeSpeed', widget: 'select', options: ['slow', 'fast'] },
          { name: 'aBoolean', widget: 'boolean', required: false, default: true },
        ],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const originalEntry = {
        id: 'entry-123',
        slug: 'test-post',
        locales: { en: { content: { title: 'Test Post' }, slug: 'test-post' } },
      };

      createDraft({ entryDraft, collection, originalEntry });

      const expectedValues = { title: 'Test Post', chargeSpeed: '', aBoolean: true };

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          originalValues: { en: expectedValues },
          currentValues: { en: expectedValues },
        }),
      );
    });

    it('should handle file collection', () => {
      const collection = {
        name: 'pages',
        _type: 'file',
        files: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const collectionFile = {
        name: 'about',
        fields: [{ name: 'title', widget: 'string' }],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection, collectionFile });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          collectionName: 'pages',
          fileName: 'about',
          fields: collectionFile.fields,
          defaultLocale: 'en',
        }),
      );
    });

    it('should set canPreview from collection config', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        editor: { preview: false },
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          canPreview: false,
          canShowSecondPane: true,
          canUseAssistant: true,
        }),
      );
    });

    it('should set canLivePreview when the option is on and there is a preview path', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        editor: { live_preview: true },
        preview_path: '/{{slug}}',
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });
      expect(entryDraft.current).toEqual(expect.objectContaining({ canLivePreview: true }));

      createDraft({ entryDraft, collection: { ...collection, preview_path: undefined } });
      expect(entryDraft.current).toEqual(expect.objectContaining({ canLivePreview: false }));
    });

    it('should set canPreview from collectionFile config', () => {
      const collection = {
        name: 'pages',
        _type: 'file',
        files: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const collectionFile = {
        name: 'about',
        fields: [],
        editor: { preview: false },
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection, collectionFile });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          canPreview: false,
          canShowSecondPane: true,
          canUseAssistant: true,
        }),
      );
    });

    it.each([
      ['second_pane', 'canShowSecondPane'],
      ['assistant', 'canUseAssistant'],
    ])('should set %s from the most specific editor config', (option, property) => {
      const i18n = {
        i18nEnabled: false,
        structureMap: {},
        allLocales: ['_default'],
        initialLocales: ['_default'],
        defaultLocale: '_default',
        canonicalSlug: { key: 'translationKey' },
      };

      const entryCollection = { name: 'posts', _type: 'entry', fields: [], _i18n: i18n };

      /**
       * Create a draft and read the property the option sets.
       * @param {any} args Arguments for `createDraft()`.
       * @returns {boolean | undefined} Value.
       */
      const resolve = (args) => {
        createDraft({ entryDraft, ...args });

        return /** @type {any} */ (entryDraft.current)?.[property];
      };

      // Global
      cmsConfig.current = /** @type {any} */ ({ editor: { [option]: false } });
      expect(resolve({ collection: entryCollection })).toBe(false);

      // Collection over global
      expect(resolve({ collection: { ...entryCollection, editor: { [option]: true } } })).toBe(
        true,
      );

      cmsConfig.current = /** @type {any} */ ({});
      expect(resolve({ collection: { ...entryCollection, editor: { [option]: false } } })).toBe(
        false,
      );

      // Collection file over collection
      expect(
        resolve({
          collection: {
            name: 'pages',
            _type: 'file',
            files: [],
            editor: { [option]: true },
            _i18n: i18n,
          },
          collectionFile: {
            name: 'about',
            fields: [],
            editor: { [option]: false },
            _i18n: i18n,
          },
        }),
      ).toBe(false);

      // Index file over collection
      getIndexFile.mockReturnValue({ fields: [], editor: { [option]: false } });
      expect(resolve({ collection: entryCollection, isIndexFile: true })).toBe(false);
    });

    it('should keep the preview sizes of the most specific editor config', () => {
      const i18n = {
        i18nEnabled: false,
        structureMap: {},
        allLocales: ['_default'],
        initialLocales: ['_default'],
        defaultLocale: '_default',
        canonicalSlug: { key: 'translationKey' },
      };

      const collection = { name: 'posts', _type: 'entry', fields: [], _i18n: i18n };
      const sizes = [{ label: 'A', width: 400 }];

      createDraft({ entryDraft, collection });
      expect(entryDraft.current?.previewSizes).toBeUndefined();

      cmsConfig.current = /** @type {any} */ ({
        editor: { preview_sizes: [{ label: 'Site', width: 300 }] },
      });
      createDraft({
        entryDraft,
        collection: { ...collection, editor: { preview_sizes: sizes } },
      });
      expect(entryDraft.current?.previewSizes).toEqual(sizes);
    });

    it('should collect the instructions for the AI Assistant from each level', () => {
      const i18n = {
        i18nEnabled: false,
        structureMap: {},
        allLocales: ['_default'],
        initialLocales: ['_default'],
        defaultLocale: '_default',
        canonicalSlug: { key: 'translationKey' },
      };

      /**
       * Create an editor configuration with instructions.
       * @param {any} instructions Instructions.
       * @returns {any} Configuration.
       */
      const config = (instructions) => ({ editor: { assistant: { instructions } } });

      cmsConfig.current = config('Site');

      const collection = { name: 'pages', _type: 'file', files: [], _i18n: i18n };
      const collectionFile = { name: 'about', fields: [], _i18n: i18n, ...config('File') };

      createDraft({ entryDraft, collection: { ...collection, ...config(' ') }, collectionFile });
      expect(entryDraft.current).toMatchObject({
        canUseAssistant: true,
        assistantInstructions: ['Site', 'File'],
      });

      createDraft({
        entryDraft,
        collection: { ...collection, editor: { assistant: false } },
        collectionFile: { ...collectionFile, editor: undefined },
      });
      expect(entryDraft.current).toMatchObject({
        canUseAssistant: false,
        assistantInstructions: ['Site'],
      });
    });

    it('should take `web_search` from the most specific `editor.assistant` object', () => {
      const i18n = {
        i18nEnabled: false,
        structureMap: {},
        allLocales: ['_default'],
        initialLocales: ['_default'],
        defaultLocale: '_default',
        canonicalSlug: { key: 'translationKey' },
      };

      const collection = { name: 'pages', _type: 'file', files: [], _i18n: i18n };
      const collectionFile = { name: 'about', fields: [], _i18n: i18n };
      /**
       * Create a configuration setting the option.
       * @param {any} assistant Value of `editor.assistant`.
       * @returns {any} Configuration.
       */
      const config = (assistant) => ({ editor: { assistant } });

      /**
       * Create a draft and read the property.
       * @param {any} site Site option.
       * @param {any} [file] Collection file option.
       * @returns {boolean | undefined} Value.
       */
      const resolve = (site, file) => {
        cmsConfig.current = config(site);
        createDraft({
          entryDraft,
          collection,
          collectionFile: { ...collectionFile, ...config(file) },
        });

        return entryDraft.current?.canSearchWeb;
      };

      expect(resolve(undefined)).toBe(true);
      expect(resolve({ web_search: false })).toBe(false);
      expect(resolve({ web_search: false }, { instructions: 'x' })).toBe(false);
      expect(resolve({ web_search: false }, { web_search: true })).toBe(true);
      expect(resolve(true, { web_search: false })).toBe(false);
    });

    it('should use true fallback when no editor.preview is set anywhere (line 120)', () => {
      // Covers the `true` fallback: when none of indexFile/collectionFile/collection/cmsConfig
      // define editor.preview, the ?? chain falls all the way to `true`.
      // No editor property → cmsConfig?.editor?.preview = undefined
      cmsConfig.current = /** @type {any} */ ({});

      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
        // no editor property → collection.editor?.preview = undefined
      };

      createDraft({ entryDraft, collection });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          canPreview: true, // falls through to the literal `true` at line 120
          canShowSecondPane: true,
          canUseAssistant: true,
        }),
      );
    });

    it('should use initial locales for new entry', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'fr', 'ja'],
          initialLocales: ['en', 'fr'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          defaultLocale: 'en',
          originalLocales: { en: true, fr: true, ja: false },
          currentLocales: { en: true, fr: true, ja: false },
        }),
      );
    });

    it('should create proxies for currentValues', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });

      expect(createProxy).toHaveBeenCalledWith(
        expect.objectContaining({
          draft: entryDraft.current,
          locale: 'en',
          target: expect.any(Object),
        }),
      );
    });

    it('should handle dynamic default values', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [{ name: 'title', widget: 'string' }],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const dynamicValues = { title: 'Dynamic Title' };

      createDraft({ entryDraft, collection, dynamicValues });

      expect(getDefaultValues).toHaveBeenCalledWith({
        fields: collection.fields,
        locale: 'en',
        defaultLocale: 'en',
        dynamicValues,
      });
    });

    it('should tell a draft opened with values given in the URL', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [{ name: 'title', widget: 'string' }],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const originalEntry = { id: 'a', slug: 'a', locales: { en: { slug: 'a', content: {} } } };
      /**
       * Create a draft, and get the property.
       * @param {any} [args] Other arguments.
       * @returns {boolean | undefined} Property.
       */
      const isPrefilled = (args) => createDraft({ entryDraft, collection, ...args }).prefilled;

      expect(isPrefilled()).toBe(false);
      expect(isPrefilled({ dynamicValues: {} })).toBe(false);
      expect(isPrefilled({ dynamicValues: { title: 'a' } })).toBe(true);
      expect(latestDraft.current).toBe(entryDraft.current);
      expect(isPrefilled({ originalEntry })).toBe(false);
      // Carried over once the entry is saved
      expect(isPrefilled({ originalEntry, prefilled: true })).toBe(true);
    });

    it('should keep the state of the editor when the draft is made again', () => {
      const collection = {
        name: 'pages',
        _type: 'file',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const collectionFile = { ...collection, name: 'home' };

      /**
       * Create an entry with the given title.
       * @param {string} title Title.
       * @returns {object} Entry.
       */
      const createEntry = (title) => ({
        id: 'a',
        slug: 'a',
        locales: { en: { slug: 'a', content: { title } } },
      });

      const draft = createDraft({
        entryDraft,
        collection,
        collectionFile,
        originalEntry: createEntry('Old'),
        expanderStates: { _: { 'title#': true } },
        prefilled: true,
      });

      const newDraft = recreateDraft({
        entryDraft,
        draft,
        originalEntry: createEntry('New'),
        extraValues: { en: { 'body:c1:name': 'a' } },
      });

      expect(entryDraft.current).toBe(newDraft);
      expect(newDraft).not.toBe(draft);
      expect(newDraft.originalValues.en.title).toBe('New');
      expect(newDraft.extraValues.en).toEqual({ 'body:c1:name': 'a' });
      expect(newDraft).toMatchObject({
        collectionName: 'pages',
        fileName: 'home',
        expanderStates: { _: { 'title#': true } },
        prefilled: true,
      });

      // The values in the components are only kept if asked to
      expect(
        recreateDraft({ entryDraft, draft: newDraft, originalEntry: createEntry('New') })
          .extraValues.en,
      ).toEqual({});
    });

    it('should set slugEditor for entry collection with an editable slug', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        identifier_field: 'title',
        slug: { editable: true },
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          defaultLocale: 'en',
          slugEditor: { en: true, ja: 'readonly' },
        }),
      );
    });

    it('should set slugEditor for an editable localized slug', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        identifier_field: 'title',
        slug: { editable: true, i18n: true },
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          defaultLocale: 'en',
          slugEditor: { en: true, ja: true },
        }),
      );
    });

    it('should hide slugEditor for existing entries with canonical slug set', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        slug: { editable: true },
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      // Entry has translationKey in content → canonicalSlug path → originalSlugs = { en: '...' }
      const originalEntry = {
        id: 'entry-123',
        locales: {
          en: { content: { translationKey: 'abc123' }, slug: 'existing-slug' },
        },
      };

      createDraft({ entryDraft, collection, originalEntry });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          defaultLocale: 'en',
          slugEditor: { en: false },
        }),
      );
    });

    it('should hide slugEditor for existing entries without canonical slug key', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        slug: { editable: true },
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      // Entry does NOT have translationKey → locale-agnostic originalSlugs = { _: 'existing-slug' }
      const originalEntry = {
        id: 'entry-456',
        locales: {
          en: { content: {}, slug: 'existing-slug' },
        },
      };

      createDraft({ entryDraft, collection, originalEntry });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          defaultLocale: 'en',
          slugEditor: { en: false },
        }),
      );
    });

    it('should fall back to the entry slug for an entry without the default locale', () => {
      // @see https://github.com/sveltia/sveltia-cms/issues/984
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        slug: { editable: true, i18n: true },
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'fr'],
          initialLocales: ['en', 'fr'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      // A localized file whose key no longer matches its counterparts is an entry of its own, with
      // only that locale, so there is no default locale content to look the key up in
      const originalEntry = {
        id: 'entry-789',
        slug: 'ancien/index',
        locales: {
          fr: { content: { translationKey: 'old/index' }, slug: 'ancien/index' },
        },
      };

      createDraft({ entryDraft, collection, originalEntry });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          originalLocales: { en: false, fr: true },
          originalSlugs: { _: 'ancien/index' },
          currentSlugs: { _: 'ancien/index' },
          slugEditor: { en: false, fr: false },
        }),
      );
    });

    it('should disable slugEditor for file collections', () => {
      const collection = {
        name: 'pages',
        _type: 'file',
        files: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const collectionFile = {
        name: 'about',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection, collectionFile });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          defaultLocale: 'en',
          slugEditor: { en: false },
        }),
      );
    });

    it('should handle index file', () => {
      const collection = {
        name: 'docs',
        _type: 'entry',
        fields: [{ name: 'title', widget: 'string' }],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const indexFile = {
        fields: [{ name: 'description', widget: 'text' }],
        editor: { preview: false },
      };

      getIndexFile.mockReturnValue(indexFile);

      createDraft({ entryDraft, collection, isIndexFile: true });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          isIndexFile: true,
          fields: indexFile.fields,
          defaultLocale: 'en',
          canPreview: false,
          canShowSecondPane: true,
          canUseAssistant: true,
        }),
      );
    });

    it('should restore backup if needed', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const originalEntry = {
        id: 'entry-123',
        slug: 'test-slug',
        locales: {
          en: { content: {}, slug: 'test-slug' },
        },
      };

      createDraft({ entryDraft, collection, originalEntry });

      expect(restoreBackupIfNeeded).toHaveBeenCalledWith({
        draft: entryDraft.current,
        confirmed: undefined,
      });
    });

    it('should take the ID of a draft started earlier, and restore it without asking', () => {
      createDraft({
        entryDraft,
        collection: {
          name: 'posts',
          _type: 'entry',
          fields: [],
          _i18n: {
            structureMap: {},
            allLocales: ['en'],
            initialLocales: ['en'],
            defaultLocale: 'en',
            canonicalSlug: { key: 'translationKey' },
          },
        },
        newDraftId: 'abc',
        restoreConfirmed: true,
      });

      expect(entryDraft.current.id).toBe('abc');
      expect(restoreBackupIfNeeded).toHaveBeenCalledWith({
        draft: entryDraft.current,
        confirmed: true,
      });
    });

    it('should replace the outgoing draft, releasing its file URLs', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const outgoingDraft = { files: { 'blob:one': {} } };

      entryDraft.current = outgoingDraft;

      const draft = createDraft({ entryDraft, collection });

      expect(revokeDraftFileURLs).toHaveBeenCalledWith(outgoingDraft);
      expect(entryDraft.current).toBe(draft);
      expect(draft.interacted).toBe(false);
    });

    it('should not restore a backup for an entry awaiting deletion', () => {
      const collection = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          structureMap: {},
          i18nEnabled: false,
          allLocales: ['_default'],
          initialLocales: ['_default'],
          defaultLocale: '_default',
          canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
        },
      });

      const originalEntry = /** @type {any} */ ({
        id: 'entry-123',
        slug: 'test-slug',
        locales: { _default: { content: {}, slug: 'test-slug' } },
        // The entry is read-only, so a cached draft could neither be restored nor saved
        workflow: { status: 'pending_deletion' },
      });

      createDraft({ entryDraft, collection, originalEntry });

      expect(restoreBackupIfNeeded).not.toHaveBeenCalled();
      // The previous draft’s backup isn’t asked about either
      expect(cancelRestoreCheck).toHaveBeenCalledOnce();
    });

    it('should handle extra values', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const extraValues = {
        en: { richTextField: '<p>Rich content</p>' },
        ja: { richTextField: '<p>リッチコンテンツ</p>' },
      };

      createDraft({ entryDraft, collection, extraValues });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          extraValues,
        }),
      );
      // Each locale gets a versioned value map of its own, holding a copy of the given values
      expect(createValueMap).toHaveBeenCalledTimes(2);
      expect(createValueMap).toHaveBeenCalledWith(extraValues.en, expect.any(Object));
      expect(vi.mocked(createValueMap).mock.calls[0][0]).not.toBe(extraValues.en);
    });

    it('should use default extra values when not provided', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          extraValues: { en: {}, ja: {} },
        }),
      );
    });

    it('should handle expander states', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const expanderStates = { en: { section1: true }, _: {} };
      const fieldGroupSelections = { author: { '': 'b' } };

      createDraft({ entryDraft, collection, expanderStates, fieldGroupSelections });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          expanderStates,
          fieldGroupSelections,
        }),
      );
    });

    it('should use default expander states when not provided', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      createDraft({ entryDraft, collection });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          expanderStates: { _: {} },
          fieldGroupSelections: {},
        }),
      );
    });

    it('should handle non-canonical slug entries', () => {
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const originalEntry = {
        id: 'entry-123',
        slug: 'test-post',
        locales: {
          en: {
            content: { title: 'Test Post' },
            slug: 'test-post',
          },
        },
      };

      createDraft({ entryDraft, collection, originalEntry });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          defaultLocale: 'en',
          originalSlugs: { _: 'test-post' },
          currentSlugs: { _: 'test-post' },
        }),
      );
    });

    it('should use ?? {} fallback when default locale content is undefined (line 139)', () => {
      // Covers the `locales?.[defaultLocale]?.content ?? {}` false branch:
      // when the entry exists but the default locale has no content yet.
      const collection = {
        name: 'posts',
        _type: 'entry',
        fields: [],
        _i18n: {
          i18nEnabled: true,
          structureMap: {},
          allLocales: ['en', 'ja'],
          initialLocales: ['en'],
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      };

      const originalEntry = {
        id: 'entry-456',
        slug: 'test-post',
        locales: {
          // 'en' locale exists but has no 'content' → triggers ?? {} fallback
          en: { slug: 'test-post' },
          ja: { content: { translationKey: 'abc' }, slug: 'test-post' },
        },
      };

      createDraft({ entryDraft, collection, originalEntry });

      expect(entryDraft.current).toEqual(
        expect.objectContaining({
          defaultLocale: 'en',
          // 'translationKey' not in {} → takes { _: slug } path
          originalSlugs: { _: 'test-post' },
        }),
      );
    });
  });
});
