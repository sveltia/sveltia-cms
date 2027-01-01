// @ts-nocheck
import { IndexedDB } from '@sveltia/utils/storage';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { clearLoadedFiles, setLoadedFiles } from '$lib/services/backends/git/shared/loaded-files';
import { formatEntryData } from '$lib/services/contents/draft/save/entry-file';
import {
  buildEntryFileChanges,
  getPreviousSha,
  isSingleFileEntry,
  resolveCacheDB,
} from '$lib/services/contents/draft/save/file-changes';
import { fileStates, updateFileState } from '$lib/services/contents/file/state';

vi.mock('$lib/services/backends', () => ({ backend: { current: null } }));

vi.mock('$lib/services/contents/draft/save/entry-file', () => ({
  formatEntryData: vi.fn(),
}));

vi.mock('@sveltia/utils/storage', () => ({ IndexedDB: vi.fn() }));

const draft = { fields: [] };
const _file = { format: 'yaml-frontmatter' };
const entry = { slug: 'a', locales: {} };

/**
 * Record the SHA of the given files as the ones the stores reflect, and create a cache database
 * mock holding newer ones, as another tab would have left it.
 * @param {Record<string, string>} shaMap Map of file paths to SHAs.
 * @returns {any} Cache database.
 */
const loadFiles = (shaMap) => {
  setLoadedFiles(Object.entries(shaMap).map(([path, sha]) => ({ path, sha })));

  return { get: vi.fn(async () => ({ sha: 'newer' })) };
};

const singleFileConfig = {
  _i18n: { i18nEnabled: false, allLocales: ['_default'], defaultLocale: '_default' },
};

const multiFileConfig = {
  _i18n: {
    i18nEnabled: true,
    allLocales: ['en', 'fr', 'de'],
    defaultLocale: 'en',
    structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
  },
};

beforeEach(() => {
  clearLoadedFiles();
});

describe('resolveCacheDB()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backend.current = null;
  });

  test('returns the provided handle', () => {
    const provided = { get: vi.fn() };

    expect(resolveCacheDB(provided)).toBe(provided);
    expect(IndexedDB).not.toHaveBeenCalled();
  });

  test('opens a handle for the current backend', () => {
    backend.current = { repository: { databaseName: 'db' } };
    resolveCacheDB();
    expect(IndexedDB).toHaveBeenCalledWith('db', 'file-cache');
  });

  test('returns undefined when no backend is configured', () => {
    expect(resolveCacheDB()).toBeUndefined();
  });
});

describe('getPreviousSha()', () => {
  test('returns undefined when previousPath is undefined', async () => {
    const result = await getPreviousSha({ previousPath: undefined });

    expect(result).toBeUndefined();
  });

  test('returns undefined for a file the stores don’t reflect', async () => {
    const result = await getPreviousSha({ previousPath: 'posts/old-post.md' });

    expect(result).toBeUndefined();
  });

  test('returns the SHA the stores reflect, not a newer one in the cache', async () => {
    const cacheDB = loadFiles({ 'posts/old-post.md': 'abc123' });
    const result = await getPreviousSha({ previousPath: 'posts/old-post.md', cacheDB });

    expect(result).toBe('abc123');
    expect(cacheDB.get).not.toHaveBeenCalled();
  });
});

describe('isSingleFileEntry()', () => {
  test('returns true when i18n is disabled', () => {
    expect(isSingleFileEntry({ i18nEnabled: false })).toBe(true);
    expect(isSingleFileEntry({ i18nEnabled: false, structureMap: {} })).toBe(true);
  });

  test('returns true for the single file structures', () => {
    expect(isSingleFileEntry({ i18nEnabled: true, structureMap: { i18nSingleFile: true } })).toBe(
      true,
    );
    expect(
      isSingleFileEntry({ i18nEnabled: true, structureMap: { i18nSingleFileDefaultRoot: true } }),
    ).toBe(true);
  });

  test('returns false for a file-per-locale structure', () => {
    expect(
      isSingleFileEntry({
        i18nEnabled: true,
        structureMap: { i18nSingleFile: false, i18nSingleFileDefaultRoot: false },
      }),
    ).toBe(false);
  });

  test('returns a falsy value when i18n is enabled without a structure map', () => {
    expect(isSingleFileEntry({ i18nEnabled: true })).toBe(false);
    expect(isSingleFileEntry({ i18nEnabled: true, structureMap: {} })).toBe(false);
  });
});

describe('buildEntryFileChanges()', () => {
  beforeEach(() => {
    vi.mocked(formatEntryData).mockImplementation(
      async ({ locale }) => `data:${locale ?? 'single'}`,
    );
  });

  test('plans a single file without a locale', async () => {
    const cacheDB = loadFiles({ 'posts/old.md': 'sha-old' });

    const planChange = vi.fn(() => ({
      action: 'move',
      slug: 'new',
      path: 'posts/new.md',
      previousPath: 'posts/old.md',
      currentPath: 'posts/old.md',
    }));

    const changes = await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file,
      entry,
      cacheDB,
      planChange,
    });

    expect(planChange).toHaveBeenCalledTimes(1);
    expect(planChange).toHaveBeenCalledWith(undefined);
    expect(changes).toEqual([
      {
        action: 'move',
        slug: 'new',
        path: 'posts/new.md',
        previousPath: 'posts/old.md',
        previousSha: 'sha-old',
        data: 'data:single',
      },
    ]);
    expect(cacheDB.get).not.toHaveBeenCalled();
    expect(formatEntryData).toHaveBeenCalledTimes(1);
    expect(formatEntryData).toHaveBeenCalledWith({
      draft,
      config: singleFileConfig,
      _file,
      entry,
      locale: undefined,
      state: {},
    });
  });

  test('leaves what is remembered about the files alone for a dry run', async () => {
    fileStates.clear();
    updateFileState('posts/old.md', { leadingComment: '# Note' });

    await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file,
      entry,
      cacheDB: undefined,
      /**
       * Test double.
       * @returns {any} Result.
       */
      planChange: () =>
        /** @type {any} */ ({
          action: 'move',
          path: 'posts/new.md',
          previousPath: 'posts/old.md',
          currentPath: 'posts/old.md',
        }),
      dryRun: true,
    });

    expect(vi.mocked(formatEntryData).mock.lastCall?.[0].state).toEqual({
      leadingComment: '# Note',
    });
    expect([...fileStates.keys()]).toEqual(['posts/old.md']);
  });

  test('passes the source text of the values read from the file being overwritten', async () => {
    const sourceMap = { price: { value: 10, source: '10.0' } };

    /**
     * Plan a file rename.
     * @returns {any} Planned change.
     */
    const planChange = () => ({
      action: 'move',
      slug: 'new',
      path: 'posts/new.md',
      previousPath: 'posts/old.md',
      currentPath: 'posts/old.md',
    });

    fileStates.clear();
    updateFileState('posts/old.md', { valueSources: sourceMap });

    await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file,
      entry,
      cacheDB: undefined,
      planChange,
    });

    expect(formatEntryData).toHaveBeenLastCalledWith(
      expect.objectContaining({ state: { valueSources: sourceMap } }),
    );
    // The renamed file takes them over
    expect(fileStates.get('posts/new.md')?.valueSources).toBe(sourceMap);

    // Not for an item of a file storing all the entries, as the source map is for the whole file
    await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file: { format: 'json', arrayFile: true },
      entry,
      cacheDB: undefined,
      planChange,
    });

    expect(formatEntryData).toHaveBeenLastCalledWith(expect.objectContaining({ state: {} }));

    fileStates.clear();
  });

  test('saves a file in the front matter format it was read in, even once renamed', async () => {
    /**
     * Plan a file rename.
     * @returns {any} Planned change.
     */
    const planChange = () => ({
      action: 'move',
      slug: 'new',
      path: 'posts/new.md',
      previousPath: 'posts/old.md',
      currentPath: 'posts/old.md',
    });

    fileStates.clear();
    updateFileState('posts/old.md', { format: 'toml-frontmatter' });

    await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file: { format: 'frontmatter' },
      entry,
      cacheDB: undefined,
      planChange,
    });

    expect(formatEntryData).toHaveBeenLastCalledWith(
      expect.objectContaining({
        _file: {
          format: 'toml-frontmatter',
          configuredFormat: 'frontmatter',
          fmDelimiters: ['+++', '+++'],
        },
      }),
    );
    // The renamed file takes it over
    expect(fileStates.get('posts/new.md')?.format).toBe('toml-frontmatter');

    fileStates.clear();
  });

  test('passes the comments at the top of the file being overwritten', async () => {
    /**
     * Plan a file rename.
     * @returns {any} Planned change.
     */
    const planChange = () => ({
      action: 'move',
      slug: 'new',
      path: 'posts/new.md',
      previousPath: 'posts/old.md',
      currentPath: 'posts/old.md',
    });

    fileStates.clear();
    updateFileState('posts/old.md', { leadingComment: '# Note' });

    await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file,
      entry,
      cacheDB: undefined,
      planChange,
    });

    expect(formatEntryData).toHaveBeenLastCalledWith(
      expect.objectContaining({ state: { leadingComment: '# Note' } }),
    );
    // The renamed file takes them over
    expect(fileStates.get('posts/new.md')?.leadingComment).toBe('# Note');

    // A new item of a file storing all the entries leaves that file’s comments alone, as the file
    // is written as a whole later
    /**
     * Plan a new item.
     * @returns {any} Planned change.
     */
    const planCreate = () => ({ action: 'create', slug: 'new', path: 'posts/new.md' });

    updateFileState('posts/new.md', { leadingComment: '# Note' });

    await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file: { format: 'yaml', arrayFile: true },
      entry,
      cacheDB: undefined,
      planChange: planCreate,
    });

    expect(formatEntryData).toHaveBeenLastCalledWith(expect.objectContaining({ state: {} }));
    expect(fileStates.get('posts/new.md')?.leadingComment).toBe('# Note');

    fileStates.clear();
  });

  test.each([[{ i18nSingleFile: true }], [{ i18nSingleFileDefaultRoot: true }]])(
    'plans a single file for the single file i18n structure %o',
    async (structureMap) => {
      const config = { _i18n: { ...multiFileConfig._i18n, structureMap } };
      const planChange = vi.fn(() => ({ action: 'create', slug: 'a', path: 'posts/a.md' }));

      const changes = await buildEntryFileChanges({
        draft,
        config,
        _file,
        entry,
        cacheDB: undefined,
        planChange,
      });

      expect(planChange.mock.calls).toEqual([[undefined]]);
      expect(changes).toEqual([
        {
          action: 'create',
          slug: 'a',
          path: 'posts/a.md',
          previousSha: undefined,
          data: 'data:single',
        },
      ]);
    },
  );

  test('plans one file per locale in the order of the locales', async () => {
    const cacheDB = loadFiles({ 'en/a.md': 'sha-en', 'fr/a.md': 'sha-fr' });

    // Resolve the data of the first locale last, so the order can’t follow the completion order
    vi.mocked(formatEntryData).mockImplementation(
      ({ locale }) =>
        new Promise((resolve) => {
          setTimeout(() => resolve(`data:${locale}`), locale === 'en' ? 20 : 0);
        }),
    );

    const planChange = vi.fn((locale) => ({
      action: 'update',
      slug: 'a',
      path: `${locale}/a.md`,
      currentPath: `${locale}/a.md`,
    }));

    const changes = await buildEntryFileChanges({
      draft,
      config: multiFileConfig,
      _file,
      entry,
      cacheDB,
      planChange,
    });

    expect(planChange.mock.calls).toEqual([['en'], ['fr'], ['de']]);
    expect(changes).toEqual([
      { action: 'update', slug: 'a', path: 'en/a.md', previousSha: 'sha-en', data: 'data:en' },
      { action: 'update', slug: 'a', path: 'fr/a.md', previousSha: 'sha-fr', data: 'data:fr' },
      { action: 'update', slug: 'a', path: 'de/a.md', previousSha: undefined, data: 'data:de' },
    ]);

    ['en', 'fr', 'de'].forEach((locale) => {
      expect(formatEntryData).toHaveBeenCalledWith({
        draft,
        config: multiFileConfig,
        _file,
        entry,
        locale,
        state: {},
      });
    });
  });

  test('skips a locale without a planned change', async () => {
    const planChange = vi.fn((locale) =>
      locale === 'fr' ? undefined : { action: 'create', slug: 'a', path: `${locale}/a.md` },
    );

    const changes = await buildEntryFileChanges({
      draft,
      config: multiFileConfig,
      _file,
      entry,
      cacheDB: undefined,
      planChange,
    });

    expect(changes.map(({ path }) => path)).toEqual(['en/a.md', 'de/a.md']);
    expect(formatEntryData).toHaveBeenCalledTimes(2);
    expect(formatEntryData).not.toHaveBeenCalledWith(expect.objectContaining({ locale: 'fr' }));
  });

  test('formats a file with the source text of the TOML dates read from it', async () => {
    const sourceMap = { date: { value: '1979-05-27', source: '1979-05-27' } };

    updateFileState('posts/old.toml', { valueSources: sourceMap });

    await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file: { format: 'toml' },
      entry,
      cacheDB: undefined,
      planChange: vi.fn(() => ({
        action: 'move',
        slug: 'new',
        path: 'posts/new.toml',
        previousPath: 'posts/old.toml',
        currentPath: 'posts/old.toml',
      })),
    });

    expect(formatEntryData).toHaveBeenCalledWith(
      expect.objectContaining({ state: { valueSources: sourceMap } }),
    );
    // The renamed file takes them over
    expect(fileStates.get('posts/new.toml')?.valueSources).toBe(sourceMap);
    fileStates.clear();
  });

  test('returns no changes when nothing is planned', async () => {
    expect(
      await buildEntryFileChanges({
        draft,
        config: singleFileConfig,
        _file,
        entry,
        cacheDB: undefined,
        planChange: vi.fn(() => undefined),
      }),
    ).toEqual([]);
    expect(formatEntryData).not.toHaveBeenCalled();
  });

  test('deletes a file without formatting its data', async () => {
    const cacheDB = loadFiles({ 'fr/a.md': 'sha-fr' });

    const planChange = vi.fn((locale) =>
      locale === 'fr'
        ? { action: 'delete', slug: 'a', path: 'fr/a.md', currentPath: 'fr/a.md' }
        : undefined,
    );

    const changes = await buildEntryFileChanges({
      draft,
      config: multiFileConfig,
      _file,
      entry,
      cacheDB,
      planChange,
    });

    expect(changes).toEqual([
      { action: 'delete', slug: 'a', path: 'fr/a.md', previousSha: 'sha-fr' },
    ]);
    expect(changes[0]).not.toHaveProperty('data');
    expect(changes[0]).not.toHaveProperty('currentPath');
    expect(formatEntryData).not.toHaveBeenCalled();
  });

  test('looks up the previous SHA by the current path, not the new or previous path', async () => {
    const cacheDB = loadFiles({
      'posts/current.md': 'sha-current',
      'posts/new.md': 'sha-new',
      'posts/previous.md': 'sha-previous',
    });

    const changes = await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file,
      entry,
      cacheDB,
      planChange: vi.fn(() => ({
        action: 'update',
        slug: 'a',
        path: 'posts/new.md',
        previousPath: 'posts/previous.md',
        currentPath: 'posts/current.md',
      })),
    });

    expect(changes[0].previousSha).toBe('sha-current');
    expect(changes[0]).not.toHaveProperty('currentPath');
  });

  test('leaves the previous SHA undefined for a new file', async () => {
    const cacheDB = loadFiles({ 'posts/a.md': 'sha-a' });

    const [change] = await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file,
      entry,
      cacheDB,
      planChange: vi.fn(() => ({ action: 'create', slug: 'a', path: 'posts/a.md' })),
    });

    expect(cacheDB.get).not.toHaveBeenCalled();
    expect(change.previousSha).toBeUndefined();
  });

  test('keeps the other properties of the plan', async () => {
    const arrayItem = { index: 1, locales: {} };

    const [change] = await buildEntryFileChanges({
      draft,
      config: singleFileConfig,
      _file,
      entry,
      cacheDB: undefined,
      planChange: vi.fn(() => ({
        action: 'update',
        slug: 'a',
        path: 'data/members.json',
        currentPath: 'data/members.json',
        arrayItem,
      })),
    });

    expect(change).toEqual({
      action: 'update',
      slug: 'a',
      path: 'data/members.json',
      previousSha: undefined,
      data: 'data:single',
      arrayItem,
    });
  });
});
