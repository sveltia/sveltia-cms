// @ts-nocheck

import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  getEntriesByCollection,
  getEntriesInCollectionFolder,
} from '$lib/services/contents/collection/entries';
import { isEntryCollection } from '$lib/services/contents/collection/predicates';
import { hasLocalizedSlugs } from '$lib/services/contents/collection/slug';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import { validatePath as _validatePath } from '$lib/services/contents/draft/validate/path';
import { getCompanionEntries, getUnpublishedEntriesByCollection } from '$lib/services/workflow';

vi.mock('$lib/services/contents/collection/predicates', () => ({
  isEntryCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
  getEntriesInCollectionFolder: vi.fn(() => []),
}));

vi.mock('$lib/services/workflow', () => {
  /** @type {import('vitest').Mock<(name: string) => any[]>} */
  const companionEntries = vi.fn(() => []);
  /** @type {import('vitest').Mock<(name: string) => any[]>} */
  const unpublishedEntriesByCollection = vi.fn(() => []);

  return {
    getCompanionEntries: companionEntries,
    getUnpublishedEntriesByCollection: unpublishedEntriesByCollection,
    // Mirror the real helper so the tests can drive it through the two it combines
    getPullRequestEntries: vi.fn((/** @type {string} */ name) => [
      ...unpublishedEntriesByCollection(name),
      ...companionEntries(name),
    ]),
    mergeUnpublishedEntries: vi.fn((entries) => entries),
    unpublishedEntries: { current: [] },
  };
});

vi.mock('$lib/services/contents/collection/slug', async (importOriginal) => ({
  ...(await importOriginal()),
  hasLocalizedSlugs: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/draft/slugs', async (importOriginal) => ({
  ...(await importOriginal()),
  getSlugs: vi.fn(() => ({ defaultLocaleSlug: 'new-page' })),
}));

/**
 * Create a collection of nested entries with the path editor enabled.
 * @param {object} [options] Options.
 * @param {boolean} [options.subfolders] Whether the collection uses the `subfolders` mode.
 * @param {boolean} [options.metaPath] Whether the path editor is enabled.
 * @param {string} [options.indexFile] Shared index file name.
 * @returns {any} Collection.
 */
const createCollection = ({ subfolders = true, metaPath = true, indexFile } = {}) => ({
  name: 'pages',
  folder: 'content/pages',
  nested: { subfolders },
  meta: metaPath ? { path: { index_file: indexFile } } : undefined,
  _i18n: { defaultLocale: 'en', structureMap: {} },
  _file: {},
});

/** @type {any} */
let currentDraft;

/**
 * Make {@link validatePath} read the given draft.
 * @param {any} draft Entry draft.
 */
const setDraft = async (draft) => {
  currentDraft = { collectionName: 'pages', ...draft };
};

/**
 * Validate the path of the draft set with {@link setDraft}.
 * @returns {object} Validation results.
 */
const validatePath = () => _validatePath(currentDraft);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isEntryCollection).mockImplementation(
    (collection) => typeof collection?.folder === 'string' && !Array.isArray(collection?.files),
  );
  // The localized folder names are looked up in the same entries
  vi.mocked(getEntriesByCollection).mockImplementation((name) =>
    getEntriesInCollectionFolder(name),
  );
  vi.mocked(getEntriesInCollectionFolder).mockReturnValue([]);
  vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue([]);
  vi.mocked(getSlugs).mockReturnValue({ defaultLocaleSlug: 'new-page' });
  vi.mocked(hasLocalizedSlugs).mockReturnValue(false);
});

describe('validatePath()', () => {
  test('skips validation when the path editor is disabled', async () => {
    await setDraft({
      collection: createCollection({ metaPath: false }),
      currentLocales: { en: true },
      currentPath: '../escape',
    });

    expect(validatePath()).toEqual({ valid: true, validities: {} });
  });

  test('accepts a plain folder path', async () => {
    await setDraft({
      collection: createCollection(),
      currentLocales: { en: true, fr: true },
      originalPath: 'docs',
      currentPath: '/guides/manual/',
    });

    expect(validatePath()).toEqual({
      valid: true,
      validities: {
        en: {
          _path: {
            patternMismatch: false,
            customError: false,
            duplicateError: false,
            valid: true,
          },
        },
        fr: {
          _path: {
            patternMismatch: false,
            customError: false,
            duplicateError: false,
            valid: true,
          },
        },
      },
    });
  });

  test('accepts the collection’s root folder', async () => {
    await setDraft({
      collection: createCollection(),
      currentLocales: { en: true },
      originalPath: 'docs',
      currentPath: '',
    });

    expect(validatePath().valid).toBe(true);
  });

  test('treats an unset path as the root folder', async () => {
    await setDraft({
      collection: createCollection(),
      currentLocales: { en: true },
      originalPath: undefined,
      currentPath: undefined,
    });

    expect(validatePath().valid).toBe(true);
  });

  test.each(['..', '../escape', 'docs/../escape', 'docs/.', './docs'])(
    'rejects the relative path %s',
    async (currentPath) => {
      await setDraft({
        collection: createCollection(),
        currentLocales: { en: true },
        originalPath: 'docs',
        currentPath,
      });

      const { valid, validities } = validatePath();

      expect(valid).toBe(false);
      expect(validities.en._path.patternMismatch).toBe(true);
    },
  );

  test('rejects a path with a backslash', async () => {
    await setDraft({
      collection: createCollection(),
      currentLocales: { en: true },
      originalPath: 'docs',
      currentPath: 'docs\\guides',
    });

    expect(validatePath().validities.en._path.patternMismatch).toBe(true);
  });

  test('rejects moving a folder into one of its own subfolders', async () => {
    await setDraft({
      collection: createCollection(),
      currentLocales: { en: true },
      originalPath: 'docs',
      currentPath: 'docs/guides',
    });

    const { valid, validities } = validatePath();

    expect(valid).toBe(false);
    expect(validities.en._path.customError).toBe(true);
  });

  test('allows the same move without the `subfolders` mode', async () => {
    await setDraft({
      collection: createCollection({ subfolders: false }),
      currentLocales: { en: true },
      originalPath: 'docs',
      currentPath: 'docs/guides',
    });

    expect(validatePath().valid).toBe(true);
  });

  test('allows a new entry in any folder', async () => {
    await setDraft({
      collection: createCollection(),
      currentLocales: { en: true },
      originalPath: '',
      currentPath: 'docs/guides',
    });

    expect(validatePath().valid).toBe(true);
  });
  describe('duplicate destinations', () => {
    test('rejects moving an entry onto a folder that another entry owns', async () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/_index', locales: {} }]),
      );

      await setDraft({
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: false,
        originalEntry: { id: 'self', subPath: 'guides/_index', locales: {} },
        originalPath: 'guides',
        currentPath: 'docs',
      });

      const { valid, validities } = validatePath();

      expect(valid).toBe(false);
      expect(validities.en._path.duplicateError).toBe(true);
    });

    test('rejects a new entry whose own folder is already taken', async () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/new-page/_index', locales: {} }]),
      );

      await setDraft({
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: true,
        originalEntry: undefined,
        originalPath: 'docs',
        currentPath: 'docs',
      });

      expect(validatePath().validities.en._path.duplicateError).toBe(true);
    });

    test('accepts a new entry in a folder that already holds an entry of its own', async () => {
      // The chosen folder is where the entry is created, so the folder’s own entry is no conflict
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/_index', locales: {} }]),
      );

      await setDraft({
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: true,
        originalEntry: undefined,
        originalPath: 'docs',
        currentPath: 'docs',
      });

      expect(validatePath().valid).toBe(true);
    });

    test('accepts the published location of an entry a pull request has moved or renamed', async () => {
      // The published version has an ID of its own once the entries are loaded again
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([
          {
            id: 'published',
            subPath: 'docs/intro',
            locales: { en: { slug: 'docs/intro', path: 'content/pages/docs/intro.md' } },
          },
        ]),
      );
      vi.mocked(getSlugs).mockReturnValue(/** @type {any} */ ({ defaultLocaleSlug: 'docs/intro' }));

      await setDraft({
        id: 'self',
        collection: createCollection({ subfolders: false }),
        currentLocales: { en: true },
        isNew: false,
        originalEntry: {
          id: 'self',
          subPath: 'docs/start',
          locales: { en: { slug: 'docs/start', path: 'content/pages/docs/start.md' } },
          workflow: { previousPaths: ['content/pages/docs/intro.md'] },
        },
        originalSlugs: { _: 'docs/start' },
        currentSlugs: { _: 'docs/intro' },
        originalPath: 'docs',
        currentPath: 'docs',
      });

      expect(validatePath().valid).toBe(true);

      // It’s another entry’s if it hasn’t come from there
      currentDraft.originalEntry.workflow.previousPaths = [];
      expect(validatePath().validities.en._path.duplicateError).toBe(true);
    });

    test('rejects a destination already claimed by an unpublished entry', async () => {
      // The published tree is still clear, but a draft awaiting review has taken the folder
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([]);
      vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/_index', locales: {} }]),
      );

      await setDraft({
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: false,
        originalEntry: { id: 'self', subPath: 'guides/_index', locales: {} },
        originalPath: 'guides',
        currentPath: 'docs',
      });

      expect(validatePath().validities.en._path.duplicateError).toBe(true);
    });

    test('rejects a destination already claimed by an entry riding along in a pull request', async () => {
      // A new entry created from a Relation field of an entry of another collection has taken the
      // folder in that entry’s pull request
      vi.mocked(getCompanionEntries).mockReturnValueOnce(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/_index', locales: {} }]),
      );

      await setDraft({
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: false,
        originalEntry: { id: 'self', subPath: 'guides/_index', locales: {} },
        originalPath: 'guides',
        currentPath: 'docs',
      });

      expect(validatePath().validities.en._path.duplicateError).toBe(true);
      expect(getCompanionEntries).toHaveBeenCalledWith('pages');
    });

    test('ignores the entry being edited', async () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'self', subPath: 'docs/_index', locales: {} }]),
      );

      await setDraft({
        id: 'self',
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: false,
        originalEntry: { id: 'self', subPath: 'docs/_index', locales: {} },
        originalPath: 'docs',
        currentPath: 'docs',
      });

      expect(validatePath().valid).toBe(true);
    });

    test('ignores a new entry that has just been saved as a draft', async () => {
      // With Editorial Workflow the entry lands in the unpublished list under the draft’s ID as
      // soon as it’s saved, and the draft — still marked new, with no original entry — is validated
      // once more to decide whether to offer sending it for review
      vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue(
        /** @type {any} */ ([{ id: 'self', subPath: 'docs/new-page/_index', locales: {} }]),
      );

      await setDraft({
        id: 'self',
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: true,
        originalEntry: undefined,
        originalPath: '',
        currentPath: 'docs',
      });

      expect(validatePath().valid).toBe(true);
    });

    test('checks every locale’s destination when the folders are localized', async () => {
      // @see https://github.com/sveltia/sveltia-cms/issues/962
      vi.mocked(hasLocalizedSlugs).mockReturnValue(true);
      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: 'history',
        localizedSlugs: { en: 'history', fr: 'equipe' },
      });
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([
          {
            id: 'parent',
            subPath: 'about/_index',
            locales: { en: { slug: 'about/_index' }, fr: { slug: 'a-propos/_index' } },
          },
          {
            id: 'other',
            subPath: 'about/team/_index',
            locales: { en: { slug: 'about/team/_index' }, fr: { slug: 'a-propos/equipe/_index' } },
          },
        ]),
      );

      await setDraft({
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true, fr: true },
        isNew: true,
        originalEntry: undefined,
        originalPath: 'about',
        currentPath: 'about',
      });

      // `about/history` is free, but `a-propos/equipe` is taken
      expect(validatePath().validities.fr._path.duplicateError).toBe(true);
    });

    test('ignores a locale whose file stays where it is', async () => {
      // Legacy content: the parent’s French folder is localized, but this entry’s French file was
      // created before folder localization existed, so it sits under the English parent name.
      // Another entry created since already occupies the French folder a rebuild would target —
      // which is no conflict, because an untouched file isn’t rebuilt
      vi.mocked(hasLocalizedSlugs).mockReturnValue(true);
      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: 'about/team/_index',
        localizedSlugs: { en: 'about/team/_index', fr: 'about/equipe/_index' },
      });

      const self = {
        id: 'self',
        subPath: 'about/team/_index',
        locales: { en: { slug: 'about/team/_index' }, fr: { slug: 'about/equipe/_index' } },
      };

      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([
          {
            id: 'parent',
            subPath: 'about/_index',
            locales: { en: { slug: 'about/_index' }, fr: { slug: 'a-propos/_index' } },
          },
          self,
          {
            id: 'other',
            subPath: 'about/staff/_index',
            locales: { en: { slug: 'about/staff/_index' }, fr: { slug: 'a-propos/equipe/_index' } },
          },
        ]),
      );

      await setDraft({
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true, fr: true },
        isNew: false,
        originalEntry: self,
        originalPath: 'about/team',
        currentPath: 'about/team',
      });

      expect(validatePath().validities.fr._path.duplicateError).toBe(false);
    });

    test('checks the file name in the folder when each entry has a file name of its own', async () => {
      // A nested entry without a shared index file is a regular file named after its slug, so a
      // file of the same name in the chosen folder would be overwritten
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/_index', locales: {} }]),
      );

      await setDraft({
        collection: createCollection({ subfolders: false, indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: true,
        originalEntry: undefined,
        originalPath: '',
        currentPath: 'docs',
      });

      expect(validatePath().valid).toBe(true);

      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/new-page', locales: {} }]),
      );

      expect(validatePath().validities.en._path.duplicateError).toBe(true);
    });

    test('checks the destination of an entry moved to another folder', async () => {
      vi.mocked(getSlugs).mockReturnValue({ defaultLocaleSlug: 'intro' });
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/intro', locales: {} }]),
      );

      const self = { id: 'self', subPath: 'intro', locales: { en: { slug: 'intro' } } };

      await setDraft({
        id: 'self',
        collection: createCollection({ subfolders: false }),
        currentLocales: { en: true },
        isNew: false,
        originalEntry: self,
        originalPath: '',
        currentPath: 'docs',
      });

      expect(validatePath().validities.en._path.duplicateError).toBe(true);
    });

    test('checks entries left out by the collection filter', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: 'docs/new-page/_index', locales: {} }]),
      );

      await setDraft({
        collection: createCollection({ indexFile: '_index' }),
        currentLocales: { en: true },
        isNew: true,
        originalEntry: undefined,
        originalPath: '',
        currentPath: 'docs',
      });

      expect(validatePath().valid).toBe(false);
    });
  });

  describe('with a `path` template', () => {
    /**
     * Set a draft of a new entry dated on the given day, filed in the `2077` folder.
     * @param {string} date Entry date.
     */
    const setDatedDraft = async (date) => {
      vi.mocked(getSlugs).mockReturnValue({ defaultLocaleSlug: 'asdfas' });
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([
          { id: 'other', subPath: '2077/2077-07-03-asdfas/index', locales: {} },
        ]),
      );

      const fields = [
        { name: 'date', widget: 'datetime', format: 'YYYY-MM-DD', time_format: false },
      ];

      await setDraft({
        collection: {
          ...createCollection({ indexFile: 'index' }),
          _type: 'entry',
          fields,
          _file: { subPath: '{{year}}-{{month}}-{{day}}-{{slug}}/index' },
        },
        fields,
        currentLocales: { en: true },
        currentValues: { en: { date } },
        isNew: true,
        originalEntry: undefined,
        originalPath: '2077',
        currentPath: '2077',
      });
    };

    test('rejects a collision at the dated path', async () => {
      await setDatedDraft('2077-07-03');

      expect(validatePath().validities.en._path.duplicateError).toBe(true);
    });

    test('allows the same title on another date', async () => {
      await setDatedDraft('2077-07-04');

      expect(validatePath().valid).toBe(true);
    });

    test.each([
      [false, false],
      [true, true],
    ])('checks the trimmed browsed folder unless picked: %s', async (pathPicked, valid) => {
      vi.mocked(getSlugs).mockReturnValue({ defaultLocaleSlug: 'asdfas' });
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(
        /** @type {any} */ ([{ id: 'other', subPath: '2077/asdfas/index', locales: {} }]),
      );

      const fields = [
        { name: 'date', widget: 'datetime', format: 'YYYY-MM-DD', time_format: false },
      ];

      await setDraft({
        collection: {
          ...createCollection({ indexFile: 'index' }),
          _type: 'entry',
          fields,
          _file: { subPath: '{{year}}/{{slug}}/index' },
        },
        fields,
        currentLocales: { en: true },
        currentValues: { en: { date: '2077-07-03' } },
        isNew: true,
        originalEntry: undefined,
        originalPath: '2077',
        currentPath: '2077',
        pathPicked,
      });

      expect(validatePath().valid).toBe(valid);
    });
  });
});
