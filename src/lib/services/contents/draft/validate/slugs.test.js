// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getOrphanedCompanionEntries } from '$lib/services/contents/collection/companions';
import {
  getEntriesByCollection,
  getEntriesInCollectionFolder,
} from '$lib/services/contents/collection/entries';
import { getSharedEntryFileName } from '$lib/services/contents/collection/nested';
import { getCompanionEntries, getUnpublishedEntriesByCollection } from '$lib/services/workflow';

import {
  validateSlugs as _validateSlugs,
  getOtherEntries,
  getSlugValidationMessage,
  getTakenSlugs,
  validateSlug,
} from './slugs';

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());
vi.mock('$lib/services/contents/collection/companions', () => ({
  getOrphanedCompanionEntries: vi.fn(() => []),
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
    // Used to look up the localized folders
    mergeUnpublishedEntries: vi.fn((/** @type {any[]} */ entries) => entries),
    unpublishedEntries: { current: [] },
  };
});
vi.mock('$lib/services/contents/collection/nested', async (importOriginal) => ({
  ...(await importOriginal()),
  getSharedEntryFileName: vi.fn(),
}));

/**
 * Create an entry.
 * @param {string} id Entry ID.
 * @param {Record<string, string>} slugs Slug for each locale.
 * @param {object} [extra] Other properties.
 * @returns {any} Entry.
 */
const createEntry = (id, slugs, extra = {}) => ({
  id,
  slug: Object.values(slugs)[0],
  subPath: Object.values(slugs)[0],
  locales: Object.fromEntries(
    Object.entries(slugs).map(([locale, slug]) => [
      locale,
      { slug, path: `content/posts/${locale}/${slug}.md` },
    ]),
  ),
  ...extra,
});

describe('draft/validate/slugs', () => {
  let mockEntryDraft;
  /**
   * Validate the mock entry draft’s slugs.
   * @returns {object} Validation results.
   */
  const validateSlugs = () => _validateSlugs(mockEntryDraft);

  beforeEach(async () => {
    vi.clearAllMocks();

    vi.mocked(getEntriesByCollection).mockReturnValue([]);
    vi.mocked(getEntriesInCollectionFolder).mockReturnValue([]);
    vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue([]);
    vi.mocked(getSharedEntryFileName).mockReturnValue(undefined);

    mockEntryDraft = {
      collection: { _type: 'entry', slug: { editable: true } },
      collectionName: 'posts',
      isNew: true,
      defaultLocale: 'en',
      originalSlugs: {},
      currentLocales: { en: true },
      currentSlugs: { en: 'test-post' },
      slugEditor: { en: false },
    };
  });

  describe('getOtherEntries', () => {
    it('should include every entry in the collection folder by default', () => {
      const listed = createEntry('a', { en: 'a' });
      const unlisted = createEntry('b', { en: 'b' });
      const unpublished = createEntry('c', { en: 'c' });

      vi.mocked(getEntriesByCollection).mockReturnValue([listed]);
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([listed, unlisted]);
      vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue([unpublished]);

      expect(getOtherEntries(mockEntryDraft)).toEqual([listed, unlisted, unpublished]);
    });

    it('should include the new entries riding along in the pull request of another entry', () => {
      const listed = createEntry('a', { en: 'a' });
      const companion = createEntry('b', { en: 'b' });

      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([listed]);
      vi.mocked(getCompanionEntries).mockReturnValueOnce([companion]);

      expect(getOtherEntries(mockEntryDraft)).toEqual([listed, companion]);
      expect(getCompanionEntries).toHaveBeenCalledWith('posts');
    });

    it('should include only the entries the collection lists with `inFolder: false`', () => {
      const listed = createEntry('a', { en: 'a' });
      const unlisted = createEntry('b', { en: 'b' });
      const unpublished = createEntry('c', { en: 'c' });

      vi.mocked(getEntriesByCollection).mockReturnValue([listed]);
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([listed, unlisted]);
      vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue([unpublished]);

      expect(getOtherEntries(mockEntryDraft, { inFolder: false })).toEqual([listed, unpublished]);
      expect(getEntriesByCollection).toHaveBeenCalledWith('posts');
    });

    it('should include the companion files without an entry only when checking the folder', () => {
      const listed = createEntry('a', { en: 'a' });
      const orphan = createEntry('b', { en: 'b' });

      vi.mocked(getEntriesByCollection).mockReturnValue([listed]);
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([listed]);
      vi.mocked(getOrphanedCompanionEntries).mockReturnValue([orphan]);

      expect(getOtherEntries(mockEntryDraft)).toEqual([listed, orphan]);
      // They’re no entries of the collection, so their values don’t count as taken
      expect(getOtherEntries(mockEntryDraft, { inFolder: false })).toEqual([listed]);

      vi.mocked(getOrphanedCompanionEntries).mockReturnValue([]);
    });

    it('should leave out the entry being edited', () => {
      const own = createEntry('a', { en: 'a' });
      const other = createEntry('b', { en: 'b' });

      vi.mocked(getEntriesByCollection).mockReturnValue([own, other]);
      mockEntryDraft.originalEntry = own;

      expect(getOtherEntries(mockEntryDraft, { inFolder: false })).toEqual([other]);
    });

    it('should leave out a new entry already saved under the draft’s ID', () => {
      // With Editorial Workflow, a new entry is saved under the draft’s ID, and the draft, which
      // still has no original entry, is then validated again
      const own = createEntry('draft-id', { en: 'test-post' });
      const other = createEntry('b', { en: 'b' });

      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([other]);
      vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue([own]);
      mockEntryDraft.id = 'draft-id';

      expect(getOtherEntries(mockEntryDraft)).toEqual([other]);
      expect(getTakenSlugs(mockEntryDraft)).toEqual({ en: ['b'] });
    });
  });

  describe('validateSlugs', () => {
    it('should return valid when slug editors are not shown', () => {
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockEntryDraft.currentSlugs = { en: 'test-post', fr: 'test-article' };
      mockEntryDraft.slugEditor = { en: false, fr: false };

      const result = validateSlugs();

      expect(result.valid).toBe(true);
      expect(result.validities.en._slug.valid).toBe(true);
      expect(result.validities.fr._slug.valid).toBe(true);
    });

    it('should not require the slug when the template can fill it', () => {
      mockEntryDraft.collection = {
        _type: 'entry',
        slug: { template: '{{title}}', editable: true },
      };
      mockEntryDraft.currentSlugs = { en: '' };
      mockEntryDraft.slugEditor = { en: true };

      const result = validateSlugs();

      expect(result.valid).toBe(true);
      expect(result.validities.en._slug.valueMissing).toBe(false);
    });

    it('should still reject whitespace when the template can fill the slug', () => {
      mockEntryDraft.collection = {
        _type: 'entry',
        slug: { template: '{{title}}', editable: true },
      };
      mockEntryDraft.currentSlugs = { en: 'my slug' };
      mockEntryDraft.slugEditor = { en: true };

      expect(validateSlugs().validities.en._slug.patternMismatch).toBe(true);
    });

    it('should not require the slug in a file collection', () => {
      mockEntryDraft.collection = { _type: 'file' };
      mockEntryDraft.currentSlugs = { en: '' };
      mockEntryDraft.slugEditor = { en: true };

      expect(validateSlugs().valid).toBe(true);
    });

    it('should return invalid when slug is empty and editor is shown', () => {
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockEntryDraft.currentSlugs = { en: '', fr: 'test-article' };
      mockEntryDraft.slugEditor = { en: true, fr: false };

      const result = validateSlugs();

      expect(result.valid).toBe(false);
      expect(result.validities.en._slug.valid).toBe(false);
      expect(result.validities.en._slug.valueMissing).toBe(true);
      expect(result.validities.fr._slug.valid).toBe(true);
    });

    it('should trim slug before validation', () => {
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockEntryDraft.currentSlugs = { en: '   ', fr: 'test' };
      mockEntryDraft.slugEditor = { en: true, fr: true };

      const result = validateSlugs();

      expect(result.valid).toBe(false);
      expect(result.validities.en._slug.valueMissing).toBe(true);
      expect(result.validities.fr._slug.valueMissing).toBe(false);
    });

    it('should invalidate slug when it contains a forward slash', () => {
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockEntryDraft.currentSlugs = { en: 'test/post', fr: 'test-article' };
      mockEntryDraft.slugEditor = { en: true, fr: false };

      const result = validateSlugs();

      expect(result.valid).toBe(false);
      expect(result.validities.en._slug.valid).toBe(false);
      expect(result.validities.en._slug.valueMissing).toBe(false);
      expect(result.validities.en._slug.patternMismatch).toBe(true);
      expect(result.validities.fr._slug.valid).toBe(true);
    });

    it('should invalidate slug when it contains whitespace', () => {
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockEntryDraft.currentSlugs = { en: 'test post', fr: 'test-article' };
      mockEntryDraft.slugEditor = { en: true, fr: false };

      const result = validateSlugs();

      expect(result.valid).toBe(false);
      expect(result.validities.en._slug.valid).toBe(false);
      expect(result.validities.en._slug.valueMissing).toBe(false);
      expect(result.validities.en._slug.patternMismatch).toBe(true);
      expect(result.validities.fr._slug.valid).toBe(true);
    });

    it('should treat an undefined slug as missing when the editor is shown', () => {
      mockEntryDraft.currentLocales = { en: true };
      mockEntryDraft.currentSlugs = { en: undefined };
      mockEntryDraft.slugEditor = { en: true };

      const result = validateSlugs();

      expect(result.valid).toBe(false);
      expect(result.validities.en._slug.valid).toBe(false);
      expect(result.validities.en._slug.valueMissing).toBe(true);
      expect(result.validities.en._slug.patternMismatch).toBe(false);
    });

    it('should require a slug the slug editor hasn’t set yet', () => {
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockEntryDraft.currentSlugs = {};
      mockEntryDraft.slugEditor = { en: true, fr: 'readonly' };

      const { valid, validities } = validateSlugs();

      expect(valid).toBe(false);
      expect(validities.en._slug.valueMissing).toBe(true);
      expect(validities.fr._slug.valueMissing).toBe(true);
    });

    it('should ignore slug for locales that are not currently enabled', () => {
      // Regression test for https://github.com/sveltia/sveltia-cms/issues/740
      mockEntryDraft.currentLocales = { en: true, fr: false };
      mockEntryDraft.currentSlugs = { en: 'test-post', fr: undefined };
      mockEntryDraft.slugEditor = { en: false, fr: true };

      const result = validateSlugs();

      expect(result.valid).toBe(true);
      expect(result.validities.en._slug.valid).toBe(true);
      expect(result.validities.fr._slug.valid).toBe(true);
      expect(result.validities.fr._slug.valueMissing).toBe(false);
    });
  });

  describe('getTakenSlugs', () => {
    it('should collect the slugs of the other entries for each locale', () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([
        createEntry('1', { en: 'hello', fr: 'bonjour' }),
      ]);
      vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue([
        createEntry('2', { en: 'draft' }),
      ]);
      mockEntryDraft.currentSlugs = { en: '', fr: '' };

      expect(getTakenSlugs(mockEntryDraft)).toEqual({ en: ['hello', 'draft'], fr: ['bonjour'] });
    });

    it('should collect the slugs for the given locales', () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([
        createEntry('1', { en: 'hello', fr: 'bonjour' }),
      ]);
      mockEntryDraft.currentSlugs = {};

      expect(getTakenSlugs(mockEntryDraft, ['fr'])).toEqual({ fr: ['bonjour'] });
    });

    it('should collect the slugs in every locale for a locale-agnostic slug', () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([
        createEntry('1', { en: 'hello', fr: 'bonjour' }),
      ]);
      mockEntryDraft.currentSlugs = { _: 'x' };

      expect(getTakenSlugs(mockEntryDraft)).toEqual({ _: ['hello', 'bonjour'] });
    });

    it('should leave out every version of the entry being edited and its own slugs', () => {
      const ownEntry = createEntry('own', { en: 'own' });

      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([
        ownEntry,
        // A published version left behind under the old slug by a renaming draft
        createEntry('old', { en: 'old-slug' }),
        // Another entry with a slug equal to the entry’s original one
        createEntry('other', { en: 'original' }),
        createEntry('taken', { en: 'taken' }),
      ]);
      mockEntryDraft.isNew = false;
      mockEntryDraft.originalEntry = {
        ...ownEntry,
        workflow: { previousPaths: ['content/posts/en/old-slug.md'] },
      };
      mockEntryDraft.originalSlugs = { en: 'original' };
      mockEntryDraft.currentSlugs = { en: 'original' };

      expect(getTakenSlugs(mockEntryDraft)).toEqual({ en: ['taken'] });
    });
  });

  describe('getTakenSlugs with localized slugs', () => {
    it('should count the entry’s own slug in another locale as taken by another entry', () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([
        createEntry('a', { en: 'chat', fr: 'discussion' }),
        createEntry('b', { en: 'cat', fr: 'chat' }),
      ]);
      mockEntryDraft.isNew = false;
      mockEntryDraft.originalEntry = createEntry('a', { en: 'chat', fr: 'discussion' });
      mockEntryDraft.originalSlugs = { en: 'chat', fr: 'discussion' };
      mockEntryDraft.currentSlugs = { en: 'chat', fr: 'chat' };

      expect(getTakenSlugs(mockEntryDraft)).toEqual({ en: ['cat'], fr: ['chat'] });
    });

    it('should report a localized slug taken by another entry in that locale', () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([
        createEntry('a', { en: 'chat', fr: 'discussion' }),
        createEntry('b', { en: 'cat', fr: 'chat' }),
      ]);
      mockEntryDraft.isNew = false;
      mockEntryDraft.collection = { _type: 'entry' };
      mockEntryDraft.originalEntry = createEntry('a', { en: 'chat', fr: 'discussion' });
      mockEntryDraft.originalSlugs = { en: 'chat', fr: 'discussion' };
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockEntryDraft.currentSlugs = { en: 'chat', fr: 'chat' };
      mockEntryDraft.slugEditor = { en: false, fr: false };

      expect(validateSlugs().validities.fr._slug.duplicateError).toBe(true);
    });
  });

  describe('getTakenSlugs for a new entry placed with the path editor', () => {
    beforeEach(() => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([
        createEntry('1', { en: 'docs/intro', fr: 'docs/intro' }),
        createEntry('2', { en: 'setup', fr: 'setup' }),
        createEntry('3', { en: 'docs/guides/start', fr: 'docs/guides/start' }),
      ]);
      mockEntryDraft.collection = {
        _type: 'entry',
        nested: { depth: 5, subfolders: false },
        meta: { path: {} },
        _i18n: { defaultLocale: 'en' },
      };
      mockEntryDraft.currentSlugs = { en: '', fr: '' };
    });

    it('should only count the file names of the entries in the chosen folder', () => {
      mockEntryDraft.currentPath = '/docs/';

      // The folders aren’t localized, so every locale’s file goes to the same folder
      expect(getTakenSlugs(mockEntryDraft)).toEqual({ en: ['intro'], fr: ['intro'] });
    });

    it('should count the file names in the localized folder of each locale', () => {
      const entries = [
        // The folder’s entry is stored beside it, and gives its name in each locale
        createEntry('1', { en: 'docs', fr: 'documents' }),
        createEntry('2', { en: 'docs/intro', fr: 'documents/introduction' }),
        createEntry('3', { en: 'setup', fr: 'installation' }),
      ];

      vi.mocked(getEntriesByCollection).mockReturnValue(entries);
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(entries);
      mockEntryDraft.collection = {
        ...mockEntryDraft.collection,
        fields: [],
        slug: '{{title | localize}}',
        _i18n: {
          i18nEnabled: true,
          defaultLocale: 'en',
          structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
        },
      };
      mockEntryDraft.currentPath = 'docs';

      expect(getTakenSlugs(mockEntryDraft)).toEqual({ en: ['intro'], fr: ['introduction'] });
    });

    it('should count the file names in the folder of a locale just enabled for an existing entry', () => {
      const entries = [
        createEntry('1', { en: 'docs', fr: 'documents' }),
        createEntry('2', { en: 'docs/intro', fr: 'documents/introduction' }),
      ];

      vi.mocked(getEntriesByCollection).mockReturnValue(entries);
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue(entries);
      mockEntryDraft.collection = {
        ...mockEntryDraft.collection,
        fields: [],
        slug: '{{title | localize}}',
        _i18n: {
          i18nEnabled: true,
          defaultLocale: 'en',
          structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
        },
      };
      mockEntryDraft.isNew = false;
      mockEntryDraft.originalLocales = { en: true, fr: false };
      mockEntryDraft.originalPath = 'docs';
      mockEntryDraft.currentPath = 'docs';

      // The entry already has a sub path in English, which other entries’ sub paths are compared to
      expect(getTakenSlugs(mockEntryDraft)).toEqual({
        en: ['docs', 'docs/intro'],
        fr: ['introduction'],
      });
    });

    it('should count the entries in the collection folder for the root folder', () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([
        createEntry('1', { en: 'docs/intro' }),
        createEntry('2', { en: 'setup' }),
      ]);
      mockEntryDraft.currentPath = '';
      mockEntryDraft.originalPath = 'docs';
      mockEntryDraft.currentSlugs = { _: '' };

      expect(getTakenSlugs(mockEntryDraft)).toEqual({ _: ['setup'] });
    });

    it('should report a slug taken in the chosen folder', () => {
      mockEntryDraft.collection.slug = { editable: true };
      mockEntryDraft.currentPath = 'docs';
      mockEntryDraft.currentSlugs = { en: 'intro' };
      mockEntryDraft.slugEditor = { en: true };

      expect(validateSlugs().validities.en._slug.duplicateError).toBe(true);

      mockEntryDraft.currentSlugs = { en: 'setup' };
      expect(validateSlugs().valid).toBe(true);
    });
  });

  describe('validateSlug', () => {
    it('should report an empty slug only when required', () => {
      expect(validateSlug({ slug: '' })).toBe('empty');
      expect(validateSlug({ slug: '  ' })).toBe('empty');
      expect(validateSlug({ slug: undefined })).toBe('empty');
      expect(validateSlug({ slug: '', required: false })).toBeUndefined();
    });

    it('should report a slash or whitespace', () => {
      expect(validateSlug({ slug: 'a/b' })).toBe('invalid');
      expect(validateSlug({ slug: 'a b' })).toBe('invalid');
      expect(validateSlug({ slug: 'ab ' })).toBe('invalid');
    });

    it('should report a leading dot, which would make a hidden dot file', () => {
      expect(validateSlug({ slug: '.hidden' })).toBe('invalid');
      expect(validateSlug({ slug: '..' })).toBe('invalid');
      expect(validateSlug({ slug: ' .net-tips', allowSpaces: true })).toBe('invalid');
      // A dot elsewhere is fine
      expect(validateSlug({ slug: 'release-2.0' })).toBeUndefined();
    });

    it('should allow a plain space when `allowSpaces` is set', () => {
      expect(validateSlug({ slug: 'Sourdough focaccia', allowSpaces: true })).toBeUndefined();
      expect(validateSlug({ slug: 'a/b', allowSpaces: true })).toBe('invalid');
      expect(validateSlug({ slug: 'a\tb', allowSpaces: true })).toBe('invalid');
      expect(validateSlug({ slug: 'a b', allowSpaces: false })).toBe('invalid');
    });

    // @see https://github.com/sveltia/sveltia-cms/issues/1093
    it('should allow a plain space when the replacement has one', async () => {
      const { cmsConfig } = await import('$lib/services/config');

      cmsConfig.current = { slug: { sanitize_replacement: ' ' } };

      try {
        expect(validateSlug({ slug: 'Sourdough focaccia' })).toBeUndefined();
        expect(validateSlug({ slug: 'a/b' })).toBe('invalid');
        expect(validateSlug({ slug: 'a\tb' })).toBe('invalid');
        expect(validateSlug({ slug: 'a\u00A0b' })).toBe('invalid');
      } finally {
        cmsConfig.current = undefined;
      }
    });

    it('should check the pattern', () => {
      const pattern = ['^[a-z]{2}$', 'Two letters'];

      expect(validateSlug({ slug: 'deu', pattern })).toBe('pattern');
      expect(validateSlug({ slug: 'de', pattern })).toBeUndefined();
      // A pattern that can’t be compiled is reported in the config instead
      expect(validateSlug({ slug: 'deu', pattern: ['[', 'Broken'] })).toBeUndefined();
    });

    it('should compare the slug with the taken ones the way it will be saved', () => {
      expect(validateSlug({ slug: 'Hello', takenSlugs: ['hello'], locale: 'en' })).toBe(
        'duplicate',
      );
      expect(validateSlug({ slug: 'hello', takenSlugs: ['world'] })).toBeUndefined();
    });
  });

  describe('getSlugValidationMessage', () => {
    it('should return the message of the pattern option', () => {
      expect(getSlugValidationMessage({ error: 'pattern', pattern: ['^a$', 'Only a'] })).toBe(
        'Only a',
      );
    });

    it('should fall back to the standard messages', () => {
      expect(getSlugValidationMessage({ error: 'pattern', pattern: ['^a$'] })).toBe(
        'edit_slug_error.pattern',
      );
      expect(getSlugValidationMessage({ error: 'duplicate' })).toBe('edit_slug_error.duplicate');
    });
  });

  describe('validateSlugs with the object form of the slug option', () => {
    it('should report a slug that doesn’t match the pattern with its message', () => {
      mockEntryDraft.collection = {
        _type: 'entry',
        slug: { editable: true, pattern: ['^[a-z]{2}$', 'Two letters'] },
      };
      mockEntryDraft.currentSlugs = { en: 'deu' };
      mockEntryDraft.slugEditor = { en: true };

      const { valid, validities } = validateSlugs();

      expect(valid).toBe(false);
      expect(validities.en._slug).toEqual({
        valueMissing: false,
        patternMismatch: false,
        customError: true,
        duplicateError: false,
        valid: false,
        customErrorMessage: 'Two letters',
      });
    });

    it('should report a slug taken by another entry', () => {
      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([createEntry('1', { en: 'de' })]);
      mockEntryDraft.collection = { _type: 'entry', slug: { editable: true } };
      mockEntryDraft.currentSlugs = { en: 'de' };
      mockEntryDraft.slugEditor = { en: true };

      const { validities } = validateSlugs();

      expect(validities.en._slug.duplicateError).toBe(true);
      expect(validities.en._slug.customErrorMessage).toBe('edit_slug_error.duplicate');
    });

    it('should not look for other entries when the slug is empty', () => {
      mockEntryDraft.collection = {
        _type: 'entry',
        slug: { template: '{{title}}', editable: true },
      };
      mockEntryDraft.currentSlugs = { en: '' };
      mockEntryDraft.slugEditor = { en: true };

      expect(validateSlugs().valid).toBe(true);
      expect(getEntriesInCollectionFolder).not.toHaveBeenCalled();
    });
  });

  describe('validateSlugs for an existing entry', () => {
    beforeEach(() => {
      mockEntryDraft.isNew = false;
      mockEntryDraft.collection = { _type: 'entry' };
      mockEntryDraft.originalSlugs = { _: 'hello' };
      mockEntryDraft.slugEditor = { en: false };
    });

    it('should not validate a slug that hasn’t been edited', () => {
      mockEntryDraft.currentSlugs = { _: 'hello' };

      expect(validateSlugs().valid).toBe(true);
      expect(getEntriesInCollectionFolder).not.toHaveBeenCalled();
    });

    it('should validate an edited slug, which is always required', () => {
      mockEntryDraft.currentSlugs = { _: '' };
      expect(validateSlugs().validities._._slug.valueMissing).toBe(true);

      vi.mocked(getEntriesInCollectionFolder).mockReturnValue([createEntry('1', { en: 'world' })]);
      mockEntryDraft.currentSlugs = { _: 'world' };
      expect(validateSlugs().validities._._slug.duplicateError).toBe(true);

      mockEntryDraft.currentSlugs = { _: 'new-world' };
      expect(validateSlugs().valid).toBe(true);
    });

    it('should leave the folder of an entry stored as an index file to the path validation', () => {
      vi.mocked(getSharedEntryFileName).mockReturnValue('index');
      mockEntryDraft.currentSlugs = { _: 'guides/renamed/index' };

      expect(validateSlugs().valid).toBe(true);
    });

    it('should not validate a file collection’s entry', () => {
      mockEntryDraft.collection = { _type: 'file' };
      mockEntryDraft.currentSlugs = { _: '' };

      expect(validateSlugs().valid).toBe(true);
    });
  });
});
