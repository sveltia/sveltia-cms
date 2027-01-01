// @ts-nocheck

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { setLoadedFiles } from '$lib/services/backends/git/shared/loaded-files';
import { fillTemplate } from '$lib/services/common/template';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import {
  buildNestedMoveChanges,
  planNestedMoves,
} from '$lib/services/contents/collection/nested/move';
import { isEntryCollection } from '$lib/services/contents/collection/predicates';
import { rewriteEntryAssetReferences } from '$lib/services/contents/draft/save/asset-references';
import {
  buildSingleFileContent,
  getFieldComments,
  getSingleFileComments,
} from '$lib/services/contents/draft/save/content';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import { serializeContent } from '$lib/services/contents/draft/save/serialize';
import { createSyntheticDraft } from '$lib/services/contents/entry/changes';
import { refreshPermalinks } from '$lib/services/contents/entry/permalink';
import { addRedirectAliases } from '$lib/services/contents/entry/redirects';
import { formatEntryFile } from '$lib/services/contents/file/format';

vi.mock('$lib/services/common/template', () => ({
  fillTemplate: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/predicates', () => ({
  isEntryCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
}));

vi.mock('$lib/services/contents/draft/save/asset-references', () => ({
  rewriteEntryAssetReferences: vi.fn(async ({ savingEntry }) => savingEntry),
}));

vi.mock('$lib/services/contents/draft/save/content', () => ({
  buildSingleFileContent: vi.fn(() => ({ title: 'Single' })),
  getFieldComments: vi.fn(() => ({})),
  getSingleFileComments: vi.fn(() => ({})),
}));

vi.mock('$lib/services/contents/draft/save/serialize', () => ({
  serializeContent: vi.fn(() => ({ title: 'Serialized' })),
}));

vi.mock('$lib/services/contents/entry/permalink', () => ({
  refreshPermalinks: vi.fn(({ entry: _entry }) => _entry),
}));

vi.mock('$lib/services/contents/entry/redirects', () => ({
  addRedirectAliases: vi.fn(({ entry: _entry }) => _entry),
}));

vi.mock('$lib/services/contents/entry/changes', () => ({
  createSyntheticDraft: vi.fn(() => ({ synthetic: true })),
}));

vi.mock('$lib/services/contents/draft/save/file-changes', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  resolveCacheDB: vi.fn(() => undefined),
}));

vi.mock('$lib/services/contents/file/format', () => ({
  formatEntryFile: vi.fn(async () => 'formatted'),
}));

/**
 * Create a single-locale entry.
 * @param {string} id Entry ID.
 * @param {string} subPath Entry’s sub path.
 * @returns {any} Entry.
 */
const entry = (id, subPath) => ({
  id,
  slug: subPath,
  subPath,
  locales: {
    en: { slug: subPath, path: `content/pages/${subPath}.md`, content: { title: subPath } },
  },
});

/** File cache database, which the previous SHA of a file is no longer looked up in. */
const cacheDB = { get: vi.fn() };

/** Files the stores reflect, which the previous SHA of each file is taken from. */
const loadedFiles = [
  'docs/intro/_index.md',
  'docs/intro/deep/_index.md',
  'docs/intro/_index.en.md',
  'fr/a-propos/equipe/_index.md',
].map((path) => ({ path: `content/pages/${path}`, sha: 'sha' }));

/** @type {any} */
const collection = {
  name: 'pages',
  folder: 'content/pages',
  nested: {},
  meta: { path: { index_file: '_index' } },
  _file: { extension: 'md' },
  _i18n: {
    i18nEnabled: false,
    allLocales: ['en'],
    defaultLocale: 'en',
    structureMap: {},
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isEntryCollection).mockImplementation(
    (_collection) => typeof _collection?.folder === 'string' && !Array.isArray(_collection?.files),
  );
  setLoadedFiles(loadedFiles);
  vi.mocked(createSyntheticDraft).mockReturnValue({ synthetic: true });
  vi.mocked(resolveCacheDB).mockReturnValue(cacheDB);
  vi.mocked(buildSingleFileContent).mockReturnValue({ title: 'Single' });
  vi.mocked(serializeContent).mockReturnValue({ title: 'Serialized' });
  vi.mocked(formatEntryFile).mockResolvedValue('formatted');
});

describe('buildNestedMoveChanges()', () => {
  test('returns nothing for a new entry', async () => {
    expect(
      await buildNestedMoveChanges({
        collection,
        originalEntry: undefined,
        savingEntry: entry('1', 'docs/_index'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('returns nothing for a collection that is not nested', async () => {
    expect(
      await buildNestedMoveChanges({
        collection: { ...collection, nested: undefined },
        originalEntry: entry('1', 'docs/_index'),
        savingEntry: entry('1', 'guides/_index'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('returns nothing when the collection doesn’t use subfolders', async () => {
    expect(
      await buildNestedMoveChanges({
        collection: { ...collection, nested: { subfolders: false } },
        originalEntry: entry('1', 'docs/intro'),
        savingEntry: entry('1', 'guides/intro'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('returns nothing when the collection has no index file', async () => {
    // Without `meta.path.index_file`, entries are regular files sharing a folder with siblings
    vi.mocked(getEntriesByCollection).mockReturnValue([
      entry('1', 'docs/intro'),
      entry('2', 'docs/other'),
      entry('3', 'docs/deep/x'),
    ]);

    expect(
      await buildNestedMoveChanges({
        collection: { ...collection, meta: { path: {} } },
        originalEntry: entry('1', 'docs/intro'),
        savingEntry: entry('1', 'guides/intro'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('returns nothing when the entry is not stored as the index file', async () => {
    vi.mocked(getEntriesByCollection).mockReturnValue([
      entry('1', 'docs/intro'),
      entry('2', 'docs/_index'),
      entry('3', 'docs/deep/_index'),
    ]);

    expect(
      await buildNestedMoveChanges({
        collection,
        originalEntry: entry('1', 'docs/intro'),
        savingEntry: entry('1', 'guides/intro'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('returns nothing when the entry is in the collection folder', async () => {
    expect(
      await buildNestedMoveChanges({
        collection,
        originalEntry: entry('1', '_index'),
        savingEntry: entry('1', 'docs/_index'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('returns nothing when the folder hasn’t changed', async () => {
    expect(
      await buildNestedMoveChanges({
        collection,
        originalEntry: entry('1', 'docs/_index'),
        savingEntry: entry('1', 'docs/index'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('returns nothing when the entry would be moved into itself', async () => {
    expect(
      await buildNestedMoveChanges({
        collection,
        originalEntry: entry('1', 'docs/_index'),
        savingEntry: entry('1', 'docs/guides/_index'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('returns nothing when the folder has no other entry', async () => {
    vi.mocked(getEntriesByCollection).mockReturnValue([entry('1', 'docs/_index')]);

    expect(
      await buildNestedMoveChanges({
        collection,
        originalEntry: entry('1', 'docs/_index'),
        savingEntry: entry('1', 'guides/_index'),
      }),
    ).toEqual({ changes: [], savingEntries: [] });
  });

  test('moves every entry below the folder', async () => {
    vi.mocked(getSingleFileComments).mockReturnValue({ title: 'Title' });
    vi.mocked(getEntriesByCollection).mockReturnValue([
      entry('1', 'docs/_index'),
      entry('2', 'docs/intro/_index'),
      entry('3', 'docs/intro/deep/_index'),
      entry('4', 'other/_index'),
    ]);

    const { changes, savingEntries } = await buildNestedMoveChanges({
      collection,
      originalEntry: entry('1', 'docs/_index'),
      savingEntry: entry('1', 'guides/manual/_index'),
    });

    expect(changes).toEqual([
      {
        action: 'move',
        slug: 'guides/manual/intro/_index',
        path: 'content/pages/guides/manual/intro/_index.md',
        previousPath: 'content/pages/docs/intro/_index.md',
        previousSha: 'sha',
        data: 'formatted',
      },
      {
        action: 'move',
        slug: 'guides/manual/intro/deep/_index',
        path: 'content/pages/guides/manual/intro/deep/_index.md',
        previousPath: 'content/pages/docs/intro/deep/_index.md',
        previousSha: 'sha',
        data: 'formatted',
      },
    ]);

    expect(savingEntries.map(({ subPath }) => subPath)).toEqual([
      'guides/manual/intro/_index',
      'guides/manual/intro/deep/_index',
    ]);

    // The field comments are written to the moved files as well
    expect(vi.mocked(formatEntryFile)).toHaveBeenCalledWith(
      expect.objectContaining({ comments: { title: 'Title' } }),
    );
  });

  test('makes the other changes to an entry before it’s moved', async () => {
    const child = entry('2', 'docs/intro/_index');
    const updateEntry = vi.fn(async (source) => ({ ...source, updated: true }));

    vi.mocked(getEntriesByCollection).mockReturnValue([entry('1', 'docs/_index'), child]);

    const { savingEntries } = await buildNestedMoveChanges({
      collection,
      originalEntry: entry('1', 'docs/_index'),
      savingEntry: entry('1', 'guides/_index'),
      updateEntry,
    });

    expect(updateEntry).toHaveBeenCalledExactlyOnceWith(child, collection);
    expect(savingEntries).toEqual([
      expect.objectContaining({ id: '2', subPath: 'guides/intro/_index', updated: true }),
    ]);
  });

  test('refreshes the permalink of every moved entry', async () => {
    vi.mocked(getEntriesByCollection).mockReturnValue([
      entry('1', 'docs/_index'),
      entry('2', 'docs/intro/_index'),
    ]);
    vi.mocked(refreshPermalinks).mockImplementationOnce(({ entry: moved }) => ({
      ...moved,
      refreshed: true,
    }));

    const { savingEntries } = await buildNestedMoveChanges({
      collection,
      originalEntry: entry('1', 'docs/_index'),
      savingEntry: entry('1', 'guides/_index'),
    });

    expect(refreshPermalinks).toHaveBeenCalledExactlyOnceWith({
      collection,
      isIndexFile: false,
      entry: expect.objectContaining({ subPath: 'guides/intro/_index' }),
    });
    expect(savingEntries[0].refreshed).toBe(true);
  });

  test('records the previous paths only when asked to', async () => {
    vi.mocked(getEntriesByCollection).mockReturnValue([
      entry('1', 'docs/_index'),
      entry('2', 'docs/intro/_index'),
    ]);

    const args = {
      collection,
      originalEntry: entry('1', 'docs/_index'),
      savingEntry: entry('1', 'guides/_index'),
    };

    await buildNestedMoveChanges({ ...args, recordRedirects: false });
    expect(addRedirectAliases).not.toHaveBeenCalled();

    await buildNestedMoveChanges(args);
    expect(addRedirectAliases).toHaveBeenCalledOnce();
  });

  test('rewrites the references to the assets of every moved entry', async () => {
    const intro = entry('2', 'docs/intro/_index');

    vi.mocked(getEntriesByCollection).mockReturnValue([entry('1', 'docs/_index'), intro]);
    vi.mocked(rewriteEntryAssetReferences).mockImplementationOnce(async ({ savingEntry }) => ({
      ...savingEntry,
      rewritten: true,
    }));

    const { savingEntries } = await buildNestedMoveChanges({
      collection,
      originalEntry: entry('1', 'docs/_index'),
      savingEntry: entry('1', 'guides/_index'),
    });

    expect(rewriteEntryAssetReferences).toHaveBeenCalledExactlyOnceWith({
      collection,
      originalEntry: intro,
      savingEntry: expect.objectContaining({ subPath: 'guides/intro/_index' }),
    });
    expect(savingEntries[0].rewritten).toBe(true);
  });

  test('moves the entries up to the collection folder', async () => {
    vi.mocked(getEntriesByCollection).mockReturnValue([
      entry('1', 'docs/_index'),
      entry('2', 'docs/intro/_index'),
    ]);

    const { changes } = await buildNestedMoveChanges({
      collection,
      originalEntry: entry('1', 'docs/_index'),
      savingEntry: entry('1', '_index'),
    });

    expect(changes[0].path).toBe('content/pages/intro/_index.md');
  });

  test('moves a single-file i18n entry missing the default locale', async () => {
    /** @type {any} */
    const i18nCollection = {
      ...collection,
      _i18n: {
        i18nEnabled: true,
        allLocales: ['en', 'fr'],
        defaultLocale: 'en',
        structureMap: { i18nSingleFile: true },
      },
    };

    /**
     * Create an entry with the French content only.
     * @param {string} id Entry ID.
     * @param {string} subPath Entry’s sub path.
     * @returns {any} Entry.
     */
    const frEntry = (id, subPath) => ({
      id,
      slug: subPath,
      subPath,
      locales: {
        fr: { slug: subPath, path: `content/pages/${subPath}.md`, content: { title: 'FR' } },
      },
    });

    vi.mocked(getEntriesByCollection).mockReturnValue([
      frEntry('1', 'docs/_index'),
      frEntry('2', 'docs/intro/_index'),
    ]);

    const { changes } = await buildNestedMoveChanges({
      collection: i18nCollection,
      originalEntry: frEntry('1', 'docs/_index'),
      savingEntry: frEntry('1', 'guides/_index'),
    });

    expect(changes).toEqual([
      expect.objectContaining({
        action: 'move',
        slug: 'guides/intro/_index',
        path: 'content/pages/guides/intro/_index.md',
        previousPath: 'content/pages/docs/intro/_index.md',
      }),
    ]);
  });

  test('moves one file per locale with a file-per-locale i18n structure', async () => {
    /** @type {any} */
    const i18nCollection = {
      ...collection,
      _i18n: {
        i18nEnabled: true,
        allLocales: ['en', 'fr'],
        defaultLocale: 'en',
        structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
      },
    };

    /**
     * Create an entry with two locales.
     * @param {string} id Entry ID.
     * @param {string} subPath Entry’s sub path.
     * @returns {any} Entry.
     */
    const i18nEntry = (id, subPath) => ({
      id,
      slug: subPath,
      subPath,
      locales: {
        en: { slug: subPath, path: `content/pages/${subPath}.en.md`, content: { title: 'EN' } },
        fr: { slug: subPath, path: `content/pages/${subPath}.fr.md`, content: undefined },
      },
    });

    vi.mocked(getFieldComments).mockReturnValue({ title: 'Title' });
    vi.mocked(getEntriesByCollection).mockReturnValue([
      i18nEntry('1', 'docs/_index'),
      i18nEntry('2', 'docs/intro/_index'),
    ]);

    const { changes } = await buildNestedMoveChanges({
      collection: i18nCollection,
      originalEntry: i18nEntry('1', 'docs/_index'),
      savingEntry: i18nEntry('1', 'guides/_index'),
    });

    expect(vi.mocked(formatEntryFile)).toHaveBeenCalledWith(
      expect.objectContaining({ comments: { title: 'Title' } }),
    );

    // The French file has no content, so it’s left out
    expect(changes).toEqual([
      {
        action: 'move',
        slug: 'guides/intro/_index',
        path: 'content/pages/guides/intro/_index.en.md',
        previousPath: 'content/pages/docs/intro/_index.en.md',
        previousSha: 'sha',
        data: 'formatted',
      },
    ]);
  });

  describe('with localized folders', () => {
    // @see https://github.com/sveltia/sveltia-cms/issues/962

    /** @type {any} */
    const i18nCollection = {
      ...collection,
      _i18n: {
        i18nEnabled: true,
        allLocales: ['en', 'fr'],
        defaultLocale: 'en',
        structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
      },
    };

    /**
     * Create an entry stored at the given sub path in each locale.
     * @param {string} id Entry ID.
     * @param {Record<string, string>} subPaths Sub path per locale.
     * @returns {any} Entry.
     */
    const i18nEntry = (id, subPaths) => ({
      id,
      slug: subPaths.en,
      subPath: subPaths.en,
      locales: Object.fromEntries(
        Object.entries(subPaths).map(([locale, subPath]) => [
          locale,
          { slug: subPath, path: `content/pages/${locale}/${subPath}.md`, content: { title: id } },
        ]),
      ),
    });

    test('moves each locale’s file from and to the localized folder', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' }),
      ]);

      const { changes, savingEntries } = await buildNestedMoveChanges({
        collection: i18nCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(changes).toEqual([
        expect.objectContaining({
          action: 'move',
          slug: 'company/team/_index',
          path: 'content/pages/en/company/team/_index.md',
          previousPath: 'content/pages/en/about/team/_index.md',
        }),
        expect.objectContaining({
          action: 'move',
          slug: 'entreprise/equipe/_index',
          path: 'content/pages/fr/entreprise/equipe/_index.md',
          previousPath: 'content/pages/fr/a-propos/equipe/_index.md',
        }),
      ]);
      expect(savingEntries[0]).toMatchObject({
        slug: 'company/team/_index',
        subPath: 'company/team/_index',
        locales: {
          en: { slug: 'company/team/_index' },
          fr: { slug: 'entreprise/equipe/_index' },
        },
      });
    });

    test('moves the descendants when the folder is renamed in one locale only', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' }),
      ]);

      const { changes, savingEntries } = await buildNestedMoveChanges({
        collection: i18nCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'about/_index', fr: 'qui-sommes-nous/_index' }),
      });

      // The English file stays where it is
      expect(changes).toEqual([
        expect.objectContaining({
          action: 'move',
          path: 'content/pages/fr/qui-sommes-nous/equipe/_index.md',
          previousPath: 'content/pages/fr/a-propos/equipe/_index.md',
        }),
      ]);
      expect(savingEntries[0]).toMatchObject({
        subPath: 'about/team/_index',
        locales: {
          en: { slug: 'about/team/_index', path: 'content/pages/en/about/team/_index.md' },
          fr: { slug: 'qui-sommes-nous/equipe/_index' },
        },
      });
    });

    test('leaves a file that is not below the localized folder', async () => {
      // The French file was never localized, so it doesn’t follow the French folder
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        i18nEntry('2', { en: 'about/team/_index', fr: 'about/team/_index' }),
      ]);

      const { changes } = await buildNestedMoveChanges({
        collection: i18nCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(changes).toEqual([
        expect.objectContaining({
          path: 'content/pages/en/company/team/_index.md',
          previousPath: 'content/pages/en/about/team/_index.md',
        }),
      ]);
    });

    test('falls back to the default locale’s folder for a locale the ancestor lacks', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index' }),
        i18nEntry('2', { en: 'about/team/_index', fr: 'about/equipe/_index' }),
      ]);

      const { changes } = await buildNestedMoveChanges({
        collection: i18nCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index' }),
        // The ancestor gets the locale now, with a localized folder
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(changes).toEqual([
        expect.objectContaining({
          path: 'content/pages/en/company/team/_index.md',
          previousPath: 'content/pages/en/about/team/_index.md',
        }),
        expect.objectContaining({
          path: 'content/pages/fr/entreprise/equipe/_index.md',
          previousPath: 'content/pages/fr/about/equipe/_index.md',
        }),
      ]);
    });

    test('falls back to the default locale’s folder for a locale the ancestor loses', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' }),
      ]);

      const savingEntry = i18nEntry('1', { en: 'company/_index' });

      // The locale is being disabled, so only the file path is known
      savingEntry.locales.fr = { path: 'content/pages/fr/entreprise/_index.md' };

      const { changes } = await buildNestedMoveChanges({
        collection: i18nCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry,
      });

      expect(changes).toEqual([
        expect.objectContaining({
          path: 'content/pages/en/company/team/_index.md',
          previousPath: 'content/pages/en/about/team/_index.md',
        }),
        expect.objectContaining({
          path: 'content/pages/fr/company/equipe/_index.md',
          previousPath: 'content/pages/fr/a-propos/equipe/_index.md',
        }),
      ]);
    });

    test('refreshes the canonical slug of every moved file', async () => {
      const localizedCollection = {
        ...i18nCollection,
        _type: 'entry',
        slug: '{{title | localize}}',
        _i18n: {
          ...i18nCollection._i18n,
          canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
        },
      };

      const original = i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' });

      // The stale key links the files, and nothing else in the content is touched
      original.locales.en.content.translationKey = 'about/team/_index';
      original.locales.fr.content.translationKey = 'about/team/_index';
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        original,
      ]);

      const { savingEntries } = await buildNestedMoveChanges({
        collection: localizedCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(savingEntries[0].locales.en.content).toEqual({
        title: '2',
        translationKey: 'company/team/_index',
      });
      expect(savingEntries[0].locales.fr.content).toEqual({
        title: '2',
        translationKey: 'company/team/_index',
      });
      // The entry in the store is left alone
      expect(original.locales.fr.content.translationKey).toBe('about/team/_index');
      expect(vi.mocked(serializeContent)).toHaveBeenCalledWith(
        expect.objectContaining({
          locale: 'fr',
          valueMap: expect.objectContaining({ translationKey: 'company/team/_index' }),
        }),
      );
    });

    test('rewrites a file that stays put when its canonical slug changes', async () => {
      // @see https://github.com/sveltia/sveltia-cms/issues/984
      const localizedCollection = {
        ...i18nCollection,
        _type: 'entry',
        slug: '{{title | localize}}',
        _i18n: {
          ...i18nCollection._i18n,
          canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
        },
      };

      const original = i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' });

      original.locales.en.content.translationKey = 'about/team/_index';
      original.locales.fr.content.translationKey = 'about/team/_index';
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        original,
      ]);

      const { changes, savingEntries } = await buildNestedMoveChanges({
        collection: localizedCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        // The folder is renamed in English only
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'a-propos/_index' }),
      });

      // The French file keeps its place but has to pick up the new key, or it would no longer be
      // linked to the English file once the entries are loaded again
      expect(changes).toEqual([
        expect.objectContaining({
          action: 'move',
          slug: 'company/team/_index',
          path: 'content/pages/en/company/team/_index.md',
          previousPath: 'content/pages/en/about/team/_index.md',
        }),
        {
          action: 'update',
          slug: 'a-propos/equipe/_index',
          path: 'content/pages/fr/a-propos/equipe/_index.md',
          previousPath: undefined,
          previousSha: 'sha',
          data: 'formatted',
        },
      ]);
      expect(vi.mocked(serializeContent)).toHaveBeenCalledWith(
        expect.objectContaining({
          locale: 'fr',
          valueMap: { title: '2', translationKey: 'company/team/_index' },
        }),
      );
      expect(savingEntries[0].locales.fr).toEqual({
        slug: 'a-propos/equipe/_index',
        path: 'content/pages/fr/a-propos/equipe/_index.md',
        content: { title: '2', translationKey: 'company/team/_index' },
      });
    });

    test('leaves a file that stays put when its canonical slug is unchanged', async () => {
      const localizedCollection = {
        ...i18nCollection,
        _type: 'entry',
        slug: '{{title | localize}}',
        _i18n: {
          ...i18nCollection._i18n,
          canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
        },
      };

      const original = i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' });

      original.locales.en.content.translationKey = 'about/team/_index';
      original.locales.fr.content.translationKey = 'about/team/_index';
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        original,
      ]);

      const { changes } = await buildNestedMoveChanges({
        collection: localizedCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        // The folder is renamed in French only, so the key, which is the English sub path, stays
        savingEntry: i18nEntry('1', { en: 'about/_index', fr: 'entreprise/_index' }),
      });

      expect(changes).toEqual([
        expect.objectContaining({
          action: 'move',
          path: 'content/pages/fr/entreprise/equipe/_index.md',
          previousPath: 'content/pages/fr/a-propos/equipe/_index.md',
        }),
      ]);
    });

    test('fills a custom canonical slug template', async () => {
      const localizedCollection = {
        ...i18nCollection,
        _type: 'entry',
        slug: '{{title | localize}}',
        _i18n: {
          ...i18nCollection._i18n,
          canonicalSlug: { key: 'translationKey', value: 'page-{{slug}}' },
        },
      };

      vi.mocked(fillTemplate).mockImplementation((template, { currentSlug }) =>
        template.replace('{{slug}}', currentSlug),
      );
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' }),
      ]);

      const { savingEntries } = await buildNestedMoveChanges({
        collection: localizedCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(savingEntries[0].locales.en.content.translationKey).toBe('page-company/team/_index');
      expect(fillTemplate).toHaveBeenCalledWith(
        'page-{{slug}}',
        expect.objectContaining({ locale: 'en', currentSlug: 'company/team/_index' }),
      );
    });

    test('fills a custom canonical slug template without the default locale’s content', async () => {
      // A pull request touching only a non-default locale leaves the entry without a default
      // locale file, and the template is still filled from what there is
      const localizedCollection = {
        ...i18nCollection,
        _type: 'entry',
        slug: '{{title | localize}}',
        _i18n: {
          ...i18nCollection._i18n,
          canonicalSlug: { key: 'translationKey', value: 'page-{{slug}}' },
        },
      };

      vi.mocked(fillTemplate).mockImplementation((template, { currentSlug }) =>
        template.replace('{{slug}}', currentSlug),
      );

      const descendant = i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' });

      descendant.locales.en.content = undefined;
      vi.mocked(getEntriesByCollection).mockReturnValue([descendant]);

      const { savingEntries } = await buildNestedMoveChanges({
        collection: localizedCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(fillTemplate).toHaveBeenCalledWith(
        'page-{{slug}}',
        expect.objectContaining({ content: {}, currentSlug: 'company/team/_index' }),
      );
      expect(savingEntries[0].locales.fr.content.translationKey).toBe('page-company/team/_index');
    });

    test('skips a locale without content when refreshing the canonical slug', async () => {
      const localizedCollection = {
        ...i18nCollection,
        _type: 'entry',
        slug: '{{title | localize}}',
        _i18n: {
          ...i18nCollection._i18n,
          canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
        },
      };

      const descendant = i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' });

      descendant.locales.fr.content = undefined;
      vi.mocked(getEntriesByCollection).mockReturnValue([descendant]);

      const { savingEntries } = await buildNestedMoveChanges({
        collection: localizedCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(savingEntries[0].locales.fr.content).toBeUndefined();
      expect(savingEntries[0].locales.en.content.translationKey).toBe('company/team/_index');
    });

    test('fills the date tags of the canonical slug from the entry’s own date', async () => {
      const { fillTemplate: actualFillTemplate } = await vi.importActual(
        '$lib/services/common/template',
      );

      vi.mocked(fillTemplate).mockImplementationOnce(actualFillTemplate);

      const child = i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' });

      child.locales.en.content.date = '2020-05-05T05:05:05Z';
      vi.mocked(getEntriesByCollection).mockReturnValue([child]);

      const { savingEntries } = await buildNestedMoveChanges({
        collection: {
          ...i18nCollection,
          _type: 'entry',
          slug: '{{title | localize}}',
          fields: [{ name: 'date', widget: 'datetime' }],
          _i18n: {
            ...i18nCollection._i18n,
            canonicalSlug: { key: 'translationKey', value: '{{year}}-{{slug}}' },
          },
        },
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(savingEntries[0].locales.en.content.translationKey).toMatch(/^2020-/);
      expect(savingEntries[0].locales.fr.content.translationKey).toMatch(/^2020-/);
    });

    test('leaves the content alone when the slugs are not localized', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' }),
      ]);

      const { savingEntries } = await buildNestedMoveChanges({
        collection: i18nCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(savingEntries[0].locales.en.content).toEqual({ title: '2' });
    });

    test('leaves a locale that has only a path', async () => {
      const descendant = i18nEntry('2', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' });

      descendant.locales.fr = { path: 'content/pages/fr/a-propos/equipe/_index.md' };
      vi.mocked(getEntriesByCollection).mockReturnValue([descendant]);

      const { savingEntries } = await buildNestedMoveChanges({
        collection: i18nCollection,
        originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        savingEntry: i18nEntry('1', { en: 'company/_index', fr: 'entreprise/_index' }),
      });

      expect(savingEntries[0].locales.fr).toEqual({
        path: 'content/pages/fr/a-propos/equipe/_index.md',
      });
    });

    test('returns nothing when no file moves', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([
        i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
        i18nEntry('2', { en: 'about/team/_index', fr: 'about/equipe/_index' }),
      ]);

      expect(
        await buildNestedMoveChanges({
          collection: i18nCollection,
          originalEntry: i18nEntry('1', { en: 'about/_index', fr: 'a-propos/_index' }),
          savingEntry: i18nEntry('1', { en: 'about/_index', fr: 'qui-sommes-nous/_index' }),
        }),
      ).toEqual({ changes: [], savingEntries: [] });
    });
  });
});

describe('planNestedMoves()', () => {
  test('plans nothing without anything to move', () => {
    const plan = planNestedMoves({ collection, savingEntry: entry('1', 'guides/_index') });

    expect(plan.descendants).toEqual([]);
    expect(plan.relocate(entry('2', 'docs/a/_index'))).toBeUndefined();
  });

  test('gives the entries below and their new locations', () => {
    vi.mocked(getEntriesByCollection).mockReturnValue([
      entry('1', 'docs/_index'),
      entry('2', 'docs/intro/_index'),
      entry('3', 'other/_index'),
    ]);

    const { descendants, relocate } = planNestedMoves({
      collection,
      originalEntry: entry('1', 'docs/_index'),
      savingEntry: entry('1', 'guides/_index'),
    });

    expect(descendants.map(({ id }) => id)).toEqual(['2']);
    expect(relocate(descendants[0])?.locales.en.path).toBe('content/pages/guides/intro/_index.md');
    // An entry outside the folder stays
    expect(relocate(entry('3', 'other/_index'))).toBeUndefined();
  });
});
