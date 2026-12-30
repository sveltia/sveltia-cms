// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { goto } from '$lib/services/app/navigation';
import { branchSelection } from '$lib/services/backends/branch-selection';
import { getCollection } from '$lib/services/contents/collection';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { backupToastState } from '$lib/services/contents/draft/backup';
import {
  backupRevision,
  backupStoreId,
  deleteBackup,
  getBackups,
} from '$lib/services/contents/draft/backup/storage';
import {
  discardLocalDraft,
  getAllLocalDrafts,
  getLocalDrafts,
  getRestorableBackups,
  loadStoredBackups,
  openLocalDraft,
  storedBackups,
  watchStoredBackups,
} from '$lib/services/contents/draft/local-drafts';
import { showContentOverlay } from '$lib/services/contents/editor';
import { user } from '$lib/services/user/account.svelte';
import { prefs } from '$lib/services/user/prefs.svelte';
import {
  getForkUnpublishedEntry,
  getRenamedUnpublishedEntry,
  getUnpublishedEntry,
} from '$lib/services/workflow';
import { createMockEntry } from '$lib/test/factories';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key), locale: { current: 'en' } }));
vi.mock('$lib/services/app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/collection/files', () => ({
  getCollectionFile: vi.fn((c, name) => c._fileMap[name]),
  getCollectionFileLabel: vi.fn(({ label }) => label),
}));
vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: {} },
  cmsConfigVersion: { current: 'v1' },
}));
vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/draft/backup', () => ({ backupToastState: { current: {} } }));
vi.mock('$lib/services/contents/draft/backup/storage', async () => ({
  backupRevision: { current: 0 },
  backupStoreId: (await import('$lib/services/utils/state.svelte')).createRawState('a'),
  deleteBackup: vi.fn(),
  getBackups: vi.fn(),
}));
vi.mock('$lib/services/contents/editor', () => ({ showContentOverlay: { current: false } }));
vi.mock('$lib/services/contents/entry/summary', async (importOriginal) => ({
  ...(await importOriginal()),
  getEntrySummary: vi.fn((_collection, { slug }) => `Summary of ${slug}`),
}));
vi.mock('$lib/services/user/prefs.svelte', () => ({ prefs: {} }));
vi.mock('$lib/services/workflow', () => ({
  getForkUnpublishedEntry: vi.fn(),
  getRenamedUnpublishedEntry: vi.fn(),
  getUnpublishedEntry: vi.fn(),
}));

const collection = /** @type {any} */ ({
  name: 'posts',
  _type: 'entry',
  fields: [],
  folder: 'content/posts',
  index_file: { name: '_index', label: 'Front Page' },
  _i18n: { defaultLocale: 'en' },
});

/**
 * Create a backup.
 * @param {string} slug Key.
 * @param {any} [override] Properties to override.
 * @returns {any} Backup.
 */
const createBackup = (slug, override = {}) => ({
  collectionName: 'posts',
  slug,
  timestamp: new Date(1000),
  cmsConfigVersion: 'v1',
  currentValues: { en: { title: `Title of ${slug}` } },
  ...override,
});

beforeEach(() => {
  prefs.useDraftBackup = undefined;
  storedBackups.current = [];
  showContentOverlay.current = false;
  vi.mocked(getEntriesByCollection).mockReturnValue([]);
  vi.mocked(getUnpublishedEntry).mockReturnValue(undefined);
  vi.mocked(getForkUnpublishedEntry).mockReturnValue(undefined);
  vi.mocked(getRenamedUnpublishedEntry).mockReturnValue(undefined);
});

describe('loadStoredBackups()', () => {
  test('forgets the backups once another user signs in', async () => {
    vi.mocked(getBackups).mockResolvedValueOnce([createBackup('hello')]);
    await loadStoredBackups();
    expect(storedBackups.current).toHaveLength(1);

    /** @type {any} */ (backupStoreId).current = 'b';
    flushSync();
    expect(storedBackups.current).toEqual([]);
  });

  test('drops what was being read for the previous user', async () => {
    /** @type {PromiseWithResolvers<any[]>} */
    const read = Promise.withResolvers();

    vi.mocked(getBackups).mockReturnValueOnce(read.promise);

    const loading = loadStoredBackups();

    /** @type {any} */ (backupStoreId).current = 'c';
    read.resolve([createBackup('hello')]);
    await loading;
    expect(storedBackups.current).toEqual([]);
  });

  test('keeps the result of the latest read', async () => {
    const { promise, resolve } = Promise.withResolvers();
    const backup = createBackup('b');

    vi.mocked(getBackups).mockReturnValueOnce(promise).mockResolvedValueOnce([backup]);

    const slow = loadStoredBackups();

    await loadStoredBackups();
    resolve([createBackup('a')]);
    await slow;

    expect(storedBackups.current).toEqual([backup]);
  });

  test('lists nothing if the backups can’t be read', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue();

    storedBackups.current = [createBackup('a')];
    vi.mocked(getBackups).mockRejectedValueOnce(new Error('No database'));
    await loadStoredBackups();

    expect(storedBackups.current).toEqual([]);
    expect(error).toHaveBeenCalledOnce();
  });
});

describe('watchStoredBackups()', () => {
  test('reads the backups unless the editor is open', async () => {
    vi.mocked(getBackups).mockResolvedValue([]);

    showContentOverlay.current = true;
    expect(watchStoredBackups()).toBeUndefined();
    expect(getBackups).not.toHaveBeenCalled();

    showContentOverlay.current = false;
    backupRevision.current += 1;

    const stop = watchStoredBackups();

    expect(getBackups).toHaveBeenCalledOnce();

    // A draft may have been saved in another tab
    const visibilityState = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    document.dispatchEvent(new Event('visibilitychange'));
    expect(getBackups).toHaveBeenCalledOnce();

    visibilityState.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(getBackups).toHaveBeenCalledTimes(2);

    stop?.();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(getBackups).toHaveBeenCalledTimes(2);
    visibilityState.mockRestore();
  });
});

describe('getRestorableBackups()', () => {
  test('gives the collection’s backups latest first, whatever the configuration then', () => {
    const a = createBackup('a');
    const b = createBackup('b', { timestamp: new Date(2000), cmsConfigVersion: 'v0' });

    storedBackups.current = [a, b, createBackup('d', { collectionName: 'pages' })];

    expect(getRestorableBackups('posts')).toEqual([b, a]);

    prefs.useDraftBackup = false;
    expect(getRestorableBackups('posts')).toEqual([]);
  });
});

describe('getLocalDrafts()', () => {
  /**
   * Get the only draft listed for the given backup.
   * @param {any} backup Backup.
   * @returns {any} Draft, if any.
   */
  const getDraft = (backup) => {
    storedBackups.current = [backup];

    return getLocalDrafts(collection)[0];
  };

  test('lists a new entry, by the title it has in any locale', () => {
    expect(
      getDraft(createBackup('?_draft=abc', { currentValues: { en: { title: 'Hi' } } })),
    ).toEqual({
      key: '?_draft=abc',
      collectionName: 'posts',
      timestamp: new Date(1000),
      title: 'Hi',
      path: '/collections/posts/new',
      state: { draftId: 'abc' },
    });
    expect(getDraft(createBackup('?_draft=abc', { templateId: '' })).path).toBe(
      '/collections/posts/new?_template=',
    );
    expect(
      getDraft(createBackup('?_draft=abc', { currentValues: { fr: { title: 'Salut' } } })).title,
    ).toBe('Salut');
    expect(getDraft(createBackup('?_draft=abc', { currentValues: {} })).title).toBe(
      'local_draft.untitled',
    );
  });

  test('lists the edits to an existing entry', () => {
    const entry = createMockEntry({ slug: 'hello' });

    vi.mocked(getEntriesByCollection).mockReturnValue([entry]);

    expect(getDraft(createBackup('hello', { baseEntry: { subPath: 'hello' } }))).toMatchObject({
      title: 'Title of hello',
      path: '/collections/posts/entries/hello',
      state: { restoreDraft: true },
    });
    // The title has been cleared
    expect(getDraft(createBackup('hello', { currentValues: { en: {} } })).title).toBe(
      'Summary of hello',
    );
  });

  test('lists the edits to an entry in a pull request, the maintainers’ or a contributor’s', () => {
    vi.mocked(getUnpublishedEntry).mockReturnValue(/** @type {any} */ ({ subPath: 'draft' }));
    vi.mocked(getForkUnpublishedEntry).mockReturnValue(/** @type {any} */ ({ subPath: 'fork' }));

    expect(getDraft(createBackup('draft')).path).toBe('/collections/posts/entries/draft');
    expect(getDraft(createBackup('fork?_pr=7')).path).toBe('/collections/posts/entries/fork?_pr=7');
    expect(getForkUnpublishedEntry).toHaveBeenCalledWith({
      collectionName: 'posts',
      subPath: 'fork',
      number: 7,
    });
  });

  test('lists a new index file backed up on another branch', () => {
    branchSelection.current = { branch: 'staging', overridden: true };

    expect(getDraft(createBackup('_index?_branch=staging'))).toMatchObject({
      title: 'Front Page',
      state: { index: true, restoreDraft: true },
    });
    branchSelection.current = { branch: undefined, overridden: false };
  });

  test('lists a new or existing index file by its label', () => {
    expect(getDraft(createBackup('_index'))).toMatchObject({
      title: 'Front Page',
      path: '/collections/posts/new',
      state: { index: true, restoreDraft: true },
    });

    vi.mocked(getEntriesByCollection).mockReturnValue([
      /** @type {any} */ ({ slug: '_index', subPath: '_index', locales: {} }),
    ]);
    expect(getDraft(createBackup('_index'))).toMatchObject({
      title: 'Summary of _index',
      path: '/collections/posts/entries/_index',
    });
  });

  test('leaves out the edits to an entry a pull request has renamed since', () => {
    vi.mocked(getEntriesByCollection).mockReturnValue([createMockEntry({ slug: 'hello' })]);
    vi.mocked(getRenamedUnpublishedEntry).mockReturnValue(
      /** @type {any} */ ({ subPath: 'renamed' }),
    );

    expect(getDraft(createBackup('hello', { baseEntry: { subPath: 'hello' } }))).toBeUndefined();
    expect(getDraft(createBackup('hello'))).toBeUndefined();
    // Nor is it taken for a new index file
    vi.mocked(getEntriesByCollection).mockReturnValue([
      /** @type {any} */ ({ slug: '_index', subPath: '_index', locales: {} }),
    ]);
    expect(getDraft(createBackup('_index'))).toBeUndefined();
  });

  test('leaves out a draft whose entry is gone or another one', () => {
    expect(getDraft(createBackup('gone'))).toBeUndefined();
    expect(getDraft(createBackup('gone?_pr=7'))).toBeUndefined();
    expect(getDraft(createBackup('_index', { baseEntry: { subPath: '_index' } }))).toBeUndefined();

    vi.mocked(getEntriesByCollection).mockReturnValue([createMockEntry({ slug: 'hello' })]);
    expect(
      getDraft(createBackup('hello', { baseEntry: { subPath: '2024/hello' } })),
    ).toBeUndefined();
  });
});

describe('getAllLocalDrafts()', () => {
  const pages = /** @type {any} */ ({
    name: 'pages',
    _type: 'file',
    _fileMap: { about: { name: 'about', label: 'About Page' } },
  });

  beforeEach(() => {
    vi.mocked(getCollection).mockImplementation((name) =>
      name === 'posts' ? collection : name === 'pages' ? pages : undefined,
    );
  });

  test('lists the drafts of entry and file collections, latest first', () => {
    storedBackups.current = [
      createBackup('?_draft=a'),
      createBackup('about', { collectionName: 'pages', timestamp: new Date(3000) }),
      createBackup('removed-file', { collectionName: 'pages' }),
      createBackup('x', { collectionName: 'gone' }),
    ];

    expect(getAllLocalDrafts()).toEqual([
      {
        key: 'about',
        collectionName: 'pages',
        timestamp: new Date(3000),
        title: 'About Page',
        path: '/collections/pages/entries/about',
        state: { restoreDraft: true },
      },
      expect.objectContaining({ key: '?_draft=a' }),
    ]);
  });

  test('leaves out a new entry’s draft once the collection has become a file collection', () => {
    storedBackups.current = [createBackup('?_draft=a', { collectionName: 'pages' })];
    expect(getAllLocalDrafts()).toEqual([]);
  });

  test('leaves out a file draft whose contributor’s pull request is gone', () => {
    storedBackups.current = [createBackup('about?_pr=7', { collectionName: 'pages' })];
    expect(getAllLocalDrafts()).toEqual([]);

    vi.mocked(getForkUnpublishedEntry).mockReturnValue(/** @type {any} */ ({}));
    expect(getAllLocalDrafts()[0].path).toBe('/collections/pages/entries/about?_pr=7');
  });

  test('lists nothing when draft backups are turned off', () => {
    prefs.useDraftBackup = false;
    storedBackups.current = [createBackup('?_draft=a')];
    expect(getAllLocalDrafts()).toEqual([]);
  });

  test('leaves out a singleton with the `admin` option the user can’t see', () => {
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        name: '_singletons',
        _type: 'singleton',
        _fileMap: { site: { name: 'site', label: 'Site', admin: true } },
      }),
    );
    storedBackups.current = [createBackup('site', { collectionName: '_singletons' })];
    expect(getAllLocalDrafts()).toHaveLength(1);

    user.account = /** @type {any} */ ({ role: 'editor' });
    expect(getAllLocalDrafts()).toEqual([]);
    user.account = undefined;
  });
});

describe('openLocalDraft()', () => {
  test('opens the editor', () => {
    openLocalDraft(/** @type {any} */ ({ path: '/new', state: { draftId: 'abc' } }));
    expect(goto).toHaveBeenCalledWith('/new', {
      state: { draftId: 'abc' },
      transitionType: 'forwards',
    });
  });
});

describe('discardLocalDraft()', () => {
  test('deletes the backup and tells the user', async () => {
    await discardLocalDraft(/** @type {any} */ ({ collectionName: 'posts', key: 'hello' }));
    expect(deleteBackup).toHaveBeenCalledWith('posts', 'hello');
    expect(backupToastState.current).toEqual({ saved: false, restored: false, deleted: true });
  });
});
