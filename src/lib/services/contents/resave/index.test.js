import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createUpdateToast } from '$lib/services/app/update-toast';
import { backend } from '$lib/services/backends';
import { lockedBranch } from '$lib/services/backends/branch-access';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { clearLoadedFiles, setLoadedFiles } from '$lib/services/backends/git/shared/loaded-files';
import { ensureVerifiedSession } from '$lib/services/backends/offline-session';
import { checkForRemoteChanges } from '$lib/services/backends/refresh';
import { saveChanges } from '$lib/services/backends/save';
import { isConfigReadonly, isReadonly, isViewer } from '$lib/services/config/readonly';
import {
  getCollection,
  getSingletonCollection,
  getValidCollections,
} from '$lib/services/contents/collection';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getCollectionFileEntry } from '$lib/services/contents/collection/files';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import {
  buildEntryUpdateChanges,
  createSyntheticDraft,
} from '$lib/services/contents/entry/changes';
import { isEntryReadonly } from '$lib/services/contents/entry/readonly';
import { combineArrayFileChanges, getArrayFileCollection } from '$lib/services/contents/file/array';
import { rewriteEntryComponents } from '$lib/services/contents/resave/components';
import { findLostKeys } from '$lib/services/contents/resave/lost-data';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

import { canResaveContent, getResaveTargets, planResave, previewResave, resaveContent } from '.';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/backends/branch-access', () => ({ lockedBranch: { current: undefined } }));
vi.mock('$lib/services/backends/offline-session', () => ({ ensureVerifiedSession: vi.fn() }));
vi.mock('$lib/services/backends/commit-prompt', () => ({ promptCommitMessage: vi.fn() }));
vi.mock('$lib/services/contents/resave/components', () => ({
  rewriteEntryComponents: vi.fn(({ entry }) => entry),
}));
vi.mock('$lib/services/contents/resave/lost-data', () => ({ findLostKeys: vi.fn() }));
vi.mock('$lib/services/backends/git/shared/integration', () => ({
  isPublishingCommit: vi.fn(() => true),
}));
vi.mock('$lib/services/backends/refresh', () => ({ checkForRemoteChanges: vi.fn() }));
vi.mock('$lib/services/backends/save', () => ({ saveChanges: vi.fn() }));
vi.mock('$lib/services/config/readonly', () => ({
  isConfigReadonly: vi.fn(() => false),
  isReadonly: vi.fn(() => false),
  isViewer: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(),
  getCollectionLabel: vi.fn((collection) => collection.name.toUpperCase()),
  getSingletonCollection: vi.fn(),
  getValidCollections: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/collection/data', () => ({
  contentUpdatesToast: { current: undefined },
}));
vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  isCollectionIndexFile: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFileEntry: vi.fn() }));
vi.mock('$lib/services/contents/draft/save/file-changes', () => ({ resolveCacheDB: vi.fn() }));
vi.mock('$lib/services/contents/entry/changes', () => ({
  buildEntryUpdateChanges: vi.fn(),
  createSyntheticDraft: vi.fn(() => ({})),
}));
vi.mock('$lib/services/contents/entry/readonly', () => ({ isEntryReadonly: vi.fn(() => false) }));
vi.mock('$lib/services/contents/file/array', () => ({
  combineArrayFileChanges: vi.fn(),
  getArrayFileCollection: vi.fn(),
}));
vi.mock('$lib/services/workflow/open-authoring', () => ({ openAuthoring: { current: false } }));

// The real boxes are read-only, while the mocked ones are plain objects
const mockBackend = /** @type {{ current: any }} */ (backend);
const mockOpenAuthoring = /** @type {{ current: boolean }} */ (openAuthoring);

/**
 * Create an entry.
 * @param {string} path File path.
 * @param {object} [options] Options.
 * @returns {any} Entry.
 */
const createEntry = (path, options = {}) => ({
  id: path,
  locales: { _default: { path, content: { title: 'Title' } } },
  ...options,
});

/** Current text of the files, as cached. */
let cache = /** @type {Record<string, any>} */ ({});
/** New data of the files, keyed by path. */
let formatted = /** @type {Record<string, string>} */ ({});
/**
 * Get the cached info of a file.
 * @param {string} path File path.
 * @returns {Promise<any>} File info.
 */
const getCached = async (path) => cache[path];

/**
 * Set up an entry collection with the given entries.
 * @param {any[]} entries Entries.
 */
const usePosts = (entries) => {
  vi.mocked(getValidCollections).mockImplementation((args) =>
    args?.type === 'entry' ? [/** @type {any} */ ({ name: 'posts' })] : [],
  );
  vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ name: 'posts', _type: 'entry' }));
  vi.mocked(getEntriesByCollection).mockReturnValue(entries);
};

beforeEach(() => {
  clearLoadedFiles();
  cache = {};
  formatted = {};
  mockOpenAuthoring.current = false;
  lockedBranch.current = undefined;
  mockBackend.current = /** @type {any} */ ({ isGit: true });
  vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => options);
  vi.mocked(findLostKeys).mockResolvedValue([]);
  contentUpdatesToast.current = /** @type {any} */ (undefined);
  vi.mocked(getValidCollections).mockReturnValue([]);
  vi.mocked(getEntriesByCollection).mockReturnValue([]);
  vi.mocked(getSingletonCollection).mockReturnValue(undefined);
  vi.mocked(getCollection).mockReturnValue(undefined);
  vi.mocked(getCollectionFileEntry).mockReturnValue(undefined);
  vi.mocked(getArrayFileCollection).mockReturnValue(undefined);
  vi.mocked(isReadonly).mockReturnValue(false);
  vi.mocked(isEntryReadonly).mockReturnValue(false);
  vi.mocked(isCollectionIndexFile).mockReturnValue(false);
  vi.mocked(resolveCacheDB).mockReturnValue(/** @type {any} */ ({ get: getCached }));
  vi.mocked(buildEntryUpdateChanges).mockImplementation(async ({ entry }) =>
    Object.values(entry.locales).map(({ path, slug }) => ({
      action: /** @type {const} */ ('update'),
      path,
      slug,
      data: formatted[path] ?? 'new\n',
    })),
  );
});

describe('canResaveContent()', () => {
  test('is true for someone who can write to the branch', () => {
    expect(canResaveContent()).toBe(true);
  });

  test('is false if the CMS is read-only', () => {
    vi.mocked(isConfigReadonly).mockReturnValueOnce(true);
    expect(canResaveContent()).toBe(false);
  });

  test('is false for a viewer', () => {
    vi.mocked(isViewer).mockReturnValueOnce(true);
    expect(canResaveContent()).toBe(false);
  });

  test('is false for an Open Authoring contributor', () => {
    mockOpenAuthoring.current = true;
    expect(canResaveContent()).toBe(false);
  });

  test('is false on a branch that can’t be written to', () => {
    lockedBranch.current = 'main';
    expect(canResaveContent()).toBe(false);
  });
});

describe('getResaveTargets()', () => {
  test('lists the entries of singletons, file and entry collections, once each', () => {
    const singletons = {
      name: '_singletons',
      _type: 'file',
      _fileMap: { about: { name: 'about' } },
    };

    const pages = {
      name: 'pages',
      _type: 'file',
      _fileMap: { home: { name: 'home' }, missing: { name: 'missing' } },
    };

    vi.mocked(getSingletonCollection).mockReturnValue(/** @type {any} */ (singletons));
    vi.mocked(getValidCollections).mockImplementation(({ type } = {}) => [
      /** @type {any} */ ({ name: type === 'file' ? 'pages' : 'posts' }),
    ]);
    vi.mocked(getCollection).mockImplementation(
      (name) => /** @type {any} */ (name === 'pages' ? pages : { name: 'posts', _type: 'entry' }),
    );
    vi.mocked(getCollectionFileEntry).mockImplementation((_collection, file) =>
      file === 'about'
        ? createEntry('data/about.yml')
        : file === 'home'
          ? createEntry('content/_index.md')
          : undefined,
    );
    vi.mocked(getEntriesByCollection).mockReturnValue([
      createEntry('content/_index.md'),
      createEntry('content/a.md'),
    ]);

    expect(getResaveTargets().map(({ entry }) => entry.id)).toEqual([
      'data/about.yml',
      'content/_index.md',
      'content/a.md',
    ]);
    expect(
      getResaveTargets({ shared: true }).map(
        ({ collection, entry }) => `${collection.name}:${entry.id}`,
      ),
    ).toEqual([
      '_singletons:data/about.yml',
      'pages:content/_index.md',
      'posts:content/_index.md',
      'posts:content/a.md',
    ]);
  });

  test('leaves out entries that are read-only or have no content', () => {
    usePosts([
      createEntry('a.md'),
      createEntry('b.md'),
      createEntry('c.md', { locales: { _default: { path: 'c.md' } } }),
    ]);
    vi.mocked(isEntryReadonly).mockImplementation((entry) => entry.id === 'b.md');

    expect(getResaveTargets().map(({ entry }) => entry.id)).toEqual(['a.md']);

    vi.mocked(isReadonly).mockReturnValue(true);
    expect(getResaveTargets()).toEqual([]);
  });

  test('reports the entries that are read-only', () => {
    usePosts([createEntry('a.md'), createEntry('b.md')]);
    vi.mocked(isEntryReadonly).mockImplementation((entry) => entry.id === 'b.md');

    const onReadonly = vi.fn();

    getResaveTargets({ onReadonly });

    expect(onReadonly).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ entry: expect.objectContaining({ id: 'b.md' }) }),
    );
  });

  test('keeps the entries stored together in one file', () => {
    usePosts([
      createEntry('all.yml', { id: 'first', arrayIndex: 0 }),
      createEntry('all.yml', { id: 'second', arrayIndex: 1 }),
    ]);

    expect(getResaveTargets()).toHaveLength(2);
  });
});

describe('planResave()', () => {
  test('only includes the files that would change, ignoring line endings', async () => {
    usePosts([createEntry('a.md'), createEntry('b.md'), createEntry('c.md')]);
    cache = {
      'a.md': { text: 'old\n' },
      'b.md': { text: 'new\r\n' },
      'c.md': { text: 'old\n' },
    };

    const plan = await planResave();

    expect(plan.changes.map(({ path }) => path)).toEqual(['a.md', 'c.md']);
    expect(plan.savingEntries.map(({ id }) => id)).toEqual(['a.md', 'c.md']);
    expect(plan.collections).toEqual([{ name: 'posts', label: 'POSTS', count: 2 }]);
    expect(plan.fileCount).toBe(2);
    expect(plan.failedPaths).toEqual([]);
  });

  test('commits and saves a copy with the rewritten components', async () => {
    const entry = createEntry('a.md');
    const copy = createEntry('a.md', { id: 'copy' });

    usePosts([entry]);
    cache = { 'a.md': { text: 'old\n' } };
    vi.mocked(rewriteEntryComponents).mockReturnValueOnce(copy);

    const plan = await planResave();

    expect(plan.savingEntries).toEqual([copy]);
    expect(buildEntryUpdateChanges).toHaveBeenCalledWith(expect.objectContaining({ entry: copy }));
  });

  test('keeps the content of a locale whose file isn’t written', async () => {
    const entry = createEntry('a.md', {
      locales: {
        en: { path: 'a.en.md', content: { body: 'old' } },
        fr: { path: 'a.fr.md', content: { body: 'old' } },
      },
    });

    const copy = {
      ...entry,
      locales: {
        en: { path: 'a.en.md', content: { body: 'new' } },
        fr: { path: 'a.fr.md', content: { body: 'new' } },
      },
    };

    usePosts([entry]);
    // The French file is in the new format already
    cache = { 'a.en.md': { text: 'old\n' }, 'a.fr.md': { text: 'new\n' } };
    formatted = { 'a.en.md': 'new\n', 'a.fr.md': 'new\n' };
    vi.mocked(rewriteEntryComponents).mockReturnValueOnce(copy);

    const plan = await planResave();

    expect(plan.savingEntries[0].locales).toEqual({
      en: copy.locales.en,
      fr: entry.locales.fr,
    });
  });

  test('logs each component left as is or losing text once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    usePosts([createEntry('a.md')]);
    cache = { 'a.md': { text: 'new\n' } };
    vi.mocked(rewriteEntryComponents).mockImplementationOnce(({ entry, onSkip, onDrop }) => {
      onSkip('a.md', 'video');
      onSkip('a.md', 'video');
      onSkip('a.md', 'aside');
      onDrop('a.md', 'video', ['autoplay', 'true']);
      onDrop('a.md', 'video', ['autoplay', 'true']);

      return entry;
    });

    await planResave();

    expect(warn.mock.calls).toEqual([
      [expect.stringContaining('“video” component in a.md')],
      [expect.stringContaining('“aside” component in a.md')],
      [expect.stringMatching(/^Re-saving a\.md would drop .+“video”.+: autoplay, true$/)],
    ]);
  });

  test('reads a file from the backend if it isn’t cached', async () => {
    const fetchFileText = vi.fn(async () => 'new\n');

    usePosts([createEntry('a.md')]);
    mockBackend.current = /** @type {any} */ ({ isGit: true, fetchFileText });

    expect((await planResave()).fileCount).toBe(0);
    expect(fetchFileText).toHaveBeenCalledWith('a.md', { working: true });
  });

  test('reads a file from the backend if another tab has cached another version', async () => {
    const fetchFileText = vi.fn(async () => 'new\n');

    usePosts([createEntry('a.md')]);
    setLoadedFiles([{ path: 'a.md', sha: 'loaded' }]);
    cache = { 'a.md': { sha: 'other', text: 'old\n' } };
    mockBackend.current = /** @type {any} */ ({ isGit: true, fetchFileText });

    expect((await planResave()).fileCount).toBe(0);
    expect(fetchFileText).toHaveBeenCalledWith('a.md', { working: true });
  });

  test('uses the cached text of the version this tab has loaded', async () => {
    const fetchFileText = vi.fn(async () => 'old\n');

    usePosts([createEntry('a.md')]);
    setLoadedFiles([{ path: 'a.md', sha: 'loaded' }]);
    cache = { 'a.md': { sha: 'loaded', text: 'new\n' } };
    mockBackend.current = /** @type {any} */ ({ isGit: true, fetchFileText });

    expect((await planResave()).fileCount).toBe(0);
    expect(fetchFileText).not.toHaveBeenCalled();
  });

  test('reads the files of a local repository rather than the cache', async () => {
    const fetchFileText = vi.fn(async () => 'new\n');

    usePosts([createEntry('a.md')]);
    cache = { 'a.md': { text: 'old\n' } };
    mockBackend.current = /** @type {any} */ ({ isGit: false, fetchFileText });

    expect((await planResave()).fileCount).toBe(0);
  });

  test('leaves alone a file that would lose data', async () => {
    usePosts([createEntry('a.md')]);
    cache = { 'a.md': { text: 'old\n' } };
    vi.mocked(findLostKeys).mockResolvedValue(['fr']);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const plan = await planResave();

    expect(plan.changes).toEqual([]);
    expect(plan.failedPaths).toEqual(['a.md']);
    expect(findLostKeys).toHaveBeenCalledWith({
      path: 'a.md',
      original: 'old\n',
      data: 'new\n',
      folder: { collectionName: 'posts', fileName: undefined },
    });
  });

  test('reports the files that can’t be read or formatted', async () => {
    usePosts([createEntry('a.md'), createEntry('b.md')]);
    vi.mocked(buildEntryUpdateChanges).mockImplementationOnce(async () => {
      throw new Error('No formatter');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const plan = await planResave();

    expect(plan.changes).toEqual([]);
    expect(plan.failedPaths).toEqual(['a.md', 'b.md']);
  });

  test('uses the fields of the index file for it', async () => {
    usePosts([createEntry('_index.md'), createEntry('a.md')]);
    vi.mocked(isCollectionIndexFile).mockImplementation((_collection, entry) =>
      entry.id.startsWith('_'),
    );
    cache = { '_index.md': { text: 'new\n' }, 'a.md': { text: 'new\n' } };

    await planResave();

    expect(vi.mocked(createSyntheticDraft).mock.calls.map(([args]) => args.isIndexFile)).toEqual([
      true,
      false,
    ]);
  });

  test('formats a file holding all the entries as a whole', async () => {
    const entries = [
      createEntry('all.yml', { id: 'first', arrayIndex: 0 }),
      createEntry('all.yml', { id: 'second', arrayIndex: 1 }),
    ];

    usePosts(entries);
    vi.mocked(getArrayFileCollection).mockReturnValue(/** @type {any} */ ({}));
    vi.mocked(combineArrayFileChanges).mockResolvedValue({
      changes: [{ action: 'update', path: 'all.yml', slug: '', data: 'combined\n' }],
      arrayFileUpdates: [],
    });
    cache = { 'all.yml': { text: 'old\n' } };

    const plan = await planResave();

    // Both changes are committed, to be combined again when saving
    expect(plan.changes).toHaveLength(2);
    expect(plan.savingEntries).toEqual(entries);
    expect(plan.fileCount).toBe(1);
  });

  test('leaves a shared file alone if one of its entries can’t be formatted', async () => {
    usePosts([
      createEntry('all.yml', { id: 'first', arrayIndex: 0 }),
      createEntry('all.yml', { id: 'second', arrayIndex: 1 }),
    ]);
    vi.mocked(buildEntryUpdateChanges)
      .mockImplementationOnce(async () => [
        { action: 'update', path: 'all.yml', slug: '', data: 'new\n' },
      ])
      .mockImplementationOnce(async () => {
        throw new Error('No formatter');
      });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const plan = await planResave();

    expect(plan.changes).toEqual([]);
    expect(plan.failedPaths).toEqual(['all.yml']);
  });

  test('can’t check a file without a cache or a backend to read it', async () => {
    usePosts([createEntry('a.md')]);
    vi.mocked(resolveCacheDB).mockReturnValue(undefined);
    mockBackend.current = undefined;
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect((await planResave()).failedPaths).toEqual(['a.md']);
  });
});

describe('previewResave()', () => {
  test('brings the content up to date first, even if that fails', async () => {
    vi.mocked(checkForRemoteChanges).mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect((await previewResave()).fileCount).toBe(0);
    expect(checkForRemoteChanges).toHaveBeenCalled();
  });
});

describe('resaveContent()', () => {
  test('commits the changes and shows the result', async () => {
    usePosts([createEntry('a.md')]);
    cache = { 'a.md': { text: 'old\n' } };

    expect(await resaveContent()).toBe(1);
    expect(saveChanges).toHaveBeenCalledWith({
      changes: [expect.objectContaining({ path: 'a.md' })],
      savingEntries: [expect.objectContaining({ id: 'a.md' })],
      options: { commitType: 'resave' },
    });
    expect(contentUpdatesToast.current).toEqual(
      createUpdateToast({ count: 1, saved: true, published: true }),
    );
  });

  test('plans again once a commit message has been entered', async () => {
    usePosts([createEntry('a.md')]);
    cache = { 'a.md': { text: 'old\n' } };
    vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => ({
      ...options,
      userMessage: 'Reorder',
    }));

    expect(await resaveContent()).toBe(1);
    expect(checkForRemoteChanges).toHaveBeenCalledTimes(2);
    expect(saveChanges).toHaveBeenCalledWith(
      expect.objectContaining({ options: { commitType: 'resave', userMessage: 'Reorder' } }),
    );
  });

  test('commits nothing if there’s nothing left once a message has been entered', async () => {
    usePosts([createEntry('a.md')]);
    cache = { 'a.md': { text: 'old\n' } };
    vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => {
      cache = { 'a.md': { text: 'new\n' } };

      return { ...options, userMessage: '' };
    });

    expect(await resaveContent()).toBe(0);
    expect(saveChanges).not.toHaveBeenCalled();
  });

  test('resumes an offline session before looking at the files', async () => {
    vi.mocked(ensureVerifiedSession).mockRejectedValueOnce(new Error('offline'));

    await expect(resaveContent()).rejects.toThrow('offline');
    expect(checkForRemoteChanges).not.toHaveBeenCalled();
  });

  test('commits nothing if no file would change', async () => {
    usePosts([createEntry('a.md')]);
    cache = { 'a.md': { text: 'new\n' } };

    expect(await resaveContent()).toBe(0);
    expect(saveChanges).not.toHaveBeenCalled();
  });

  test('does nothing for someone who can’t write to the branch', async () => {
    vi.mocked(isViewer).mockReturnValueOnce(true);

    expect(await resaveContent()).toBe(0);
    expect(checkForRemoteChanges).not.toHaveBeenCalled();
  });
});
