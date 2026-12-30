// @ts-nocheck
// @vitest-environment happy-dom

import { isProxy } from 'node:util/types';

import { IndexedDB } from '@sveltia/utils/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { entryLocks, getDraftLockKey, getOthersLock } from '$lib/services/additions/locks.svelte';
import { getAdditions } from '$lib/services/app/additions';
import { cmsConfigVersion } from '$lib/services/config';
import { isDraftModified } from '$lib/services/contents/draft';
import { createState } from '$lib/services/utils/state.svelte';

vi.mock('$lib/services/contents/draft/asset-metadata', () => ({
  // The edits that can still be saved
  getSavableAssetMetadata: vi.fn((_draft, assetMetadata) =>
    Object.fromEntries(
      Object.entries(assetMetadata).filter(([path]) => !path.startsWith('unsavable/')),
    ),
  ),
}));
vi.mock('@sveltia/utils/storage');
vi.mock('$lib/services/user/account.svelte', () => ({
  user: { account: { backendName: 'local' } },
}));
// Covered on its own
vi.mock('$lib/services/user/adopt-legacy', () => ({ adoptLegacyRecords: vi.fn(async () => {}) }));
// Sveltia CMS Additions is loaded, with its real entry locks
vi.mock('$lib/services/app/additions', () => ({ getAdditions: vi.fn() }));
vi.mock('@sveltia/utils/file', () => ({
  getBlobRegex: vi.fn((flags = '') => new RegExp('\\bblob:http://localhost/[\\w-]+\\b', flags)),
}));
vi.mock('@sveltia/utils/object', async (importOriginal) => ({
  ...(await importOriginal()),
  toRaw: vi.fn((val) => val),
}));

const { toRaw } = await import('@sveltia/utils/object');

vi.mock('$lib/services/assets/info', () => ({
  // The real helper wraps an SVG image; the URL is all that matters here
  createDisplayBlobURL: vi.fn(async (/** @type {Blob} */ blob) => URL.createObjectURL(blob)),
}));
vi.mock('$lib/services/config', () => ({
  cmsConfigVersion: { current: undefined },
}));
// Mock only the modification check, so the real `suspendAutoDuplication` still runs its callback
vi.mock('$lib/services/contents/draft', async () => ({
  ...(await vi.importActual('$lib/services/contents/draft')),
  isDraftModified: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/draft/create/proxy.svelte', () => ({
  createProxy: vi.fn(({ target }) => target),
}));
vi.mock('$lib/services/contents/draft/create/versioned-map.svelte', async (importOriginal) => ({
  ...(await importOriginal()),
  createValueMap: vi.fn((target) => target),
}));
vi.mock('$lib/services/contents/collection/entries/reorder/config', () => ({
  getOrderFieldKey: vi.fn(() => undefined),
}));
vi.mock('$lib/services/backends', () => ({
  // Simulate the backend being initialized
  backend: { current: { repository: { databaseName: 'test-db' } } },
}));

const mockPrefs = vi.hoisted(() => ({ useDraftBackup: /** @type {boolean | undefined} */ (true) }));

vi.mock('$lib/services/user/prefs.svelte', () => ({
  prefs: mockPrefs,
}));

// Loaded transitively, and a `.svelte.js` module compiles differently for the client runtime this
// test uses, so leaving it in would mis-merge its coverage with that of the Node-environment tests
vi.mock('$lib/services/user/env.svelte', () => ({
  env: {},
  initUserEnvDetection: vi.fn(),
}));

describe('draft/backup', () => {
  /** @type {any} */
  const mockBackupDB = {
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    values: vi.fn(),
  };

  /** Whether the user has interacted with the editor, copied into the drafts below. */
  let interacted = false;
  let saveBackup;
  let restoreDialogState;
  let backupToastState;
  let restoreBackupIfNeeded;
  let showBackupToastIfNeeded;
  let resetBackupToastState;
  let scheduleBackup;
  let cancelBackup;
  let flushBackup;

  // Mock IndexedDB constructor to return our mock (must happen before importing backup module)
  // Vitest 4 requires proper constructor with 'class' keyword
  /** @type {any} */
  class MockIndexedDB {
    /**
     * Creates an instance of MockIndexedDB with mock methods.
     */
    constructor() {
      // Copy all methods from mockBackupDB to this instance
      Object.assign(this, mockBackupDB);
    }
  }

  vi.mocked(IndexedDB).mockImplementation(MockIndexedDB);

  beforeEach(async () => {
    vi.clearAllMocks();
    mockPrefs.useDraftBackup = true;
    interacted = false;

    // Import module (happens once, uses the mock set up above)
    const backupModule = await import('$lib/services/contents/draft/backup');

    // Wait for the effect that initializes the database
    await new Promise((resolve) => {
      setTimeout(resolve);
    });

    ({
      saveBackup,
      restoreDialogState,
      backupToastState,
      restoreBackupIfNeeded,
      showBackupToastIfNeeded,
      resetBackupToastState,
      scheduleBackup,
      cancelBackup,
      flushBackup,
    } = backupModule);

    // Mock stores
    mockPrefs.useDraftBackup = true;
    cmsConfigVersion.current = 'v1.0.0';
    backupModule.backupToastState.current = { saved: false, restored: false, deleted: false };
    // A test may leave the dialog waiting for an answer
    backupModule.restoreDialogState.current = { show: false };
    vi.mocked(isDraftModified).mockReturnValue(false);
    interacted = false;
  });

  describe('saveBackup', () => {
    beforeEach(() => {
      vi.mocked(getAdditions).mockReturnValue(
        /** @type {any} */ ({ getDraftLockKey, getOthersLock }),
      );
    });

    it('should still save the changes made before someone took over the entry', async () => {
      mockPrefs.useDraftBackup = true;
      vi.mocked(isDraftModified).mockReturnValue(true);

      const draft = {
        collectionName: 'posts',
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
        interacted: true,
      };

      const key = /** @type {string} */ (getDraftLockKey(draft));

      Object.assign(entryLocks, {
        connection: 'mine',
        locks: { [key]: { key, user_id: 'u2', name: 'Bob', since: '', connection: 'theirs' } },
      });

      try {
        await saveBackup(draft);
      } finally {
        Object.assign(entryLocks, { connection: '', locks: {} });
      }

      expect(mockBackupDB.put).toHaveBeenCalledWith(
        expect.objectContaining({ collectionName: 'posts', slug: 'my-post' }),
      );
    });

    it('should save backup when draft is modified', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      vi.mocked(isDraftModified).mockReturnValue(true);
      interacted = true;

      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
        interacted,
      };

      await saveBackup(draft);

      expect(mockBackupDB.put).toHaveBeenCalledWith(
        expect.objectContaining({
          cmsConfigVersion: 'v1.0.0',
          collectionName: 'posts',
          slug: 'my-post',
          currentLocales: { en: true },
          currentSlugs: { en: 'my-post' },
          currentValues: { en: { title: 'My Post' } },
          files: {},
        }),
      );
    });

    it('should include the pending entries as plain objects', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      vi.mocked(isDraftModified).mockReturnValue(true);
      interacted = true;

      const pendingEntry = {
        collectionName: 'tags',
        entry: { id: 'new', slug: 'svelte', subPath: 'svelte', locales: {} },
        changes: [{ action: 'create', path: 'content/tags/svelte.md', data: 'title: Svelte' }],
        savingAssets: [],
        values: ['svelte'],
      };

      const draft = createState({
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { 'tags.0': 'svelte' } },
        files: {},
        interacted,
        pendingEntries: [pendingEntry],
      });

      await saveBackup(/** @type {any} */ (draft));

      const [backup] = mockBackupDB.put.mock.calls[0];

      expect(backup.pendingEntries).toEqual([pendingEntry]);
      // Detached from the reactive draft, so IndexedDB can clone it
      expect(backup.pendingEntries[0]).not.toBe(draft.pendingEntries[0]);
    });

    it('should not save backup when draft is not modified', async () => {
      mockPrefs.useDraftBackup = true;
      vi.mocked(isDraftModified).mockReturnValue(false);
      interacted = true;

      mockBackupDB.get.mockResolvedValue(undefined);

      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
        interacted,
      };

      await saveBackup(draft);

      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });

    it('should delete existing backup when draft is not modified', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      vi.mocked(isDraftModified).mockReturnValue(false);
      interacted = true;

      const existingBackup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
      };

      mockBackupDB.get.mockResolvedValue(existingBackup);

      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
        interacted,
      };

      await saveBackup(draft);

      expect(mockBackupDB.delete).toHaveBeenCalledWith(['posts', 'my-post']);
    });

    it('should not save backup when preference is disabled', async () => {
      mockPrefs.useDraftBackup = false;

      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
        interacted,
      };

      await saveBackup(draft);

      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });

    it('should default to enabled (true) when useDraftBackup is undefined', async () => {
      mockPrefs.useDraftBackup = undefined;

      vi.mocked(isDraftModified).mockReturnValue(true);
      interacted = true;

      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
        interacted,
      };

      await saveBackup(draft);

      // Should proceed to save since useDraftBackup defaults to true
      expect(mockBackupDB.put).toHaveBeenCalled();
    });

    it('should use fileName for file collection', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      vi.mocked(isDraftModified).mockReturnValue(true);
      interacted = true;

      const draft = {
        collectionName: 'pages',
        fileName: 'about',
        originalEntry: undefined,
        currentLocales: { en: true },
        currentSlugs: { en: 'about' },
        currentValues: { en: { title: 'About' } },
        files: {},
        interacted,
      };

      await saveBackup(draft);

      expect(mockBackupDB.put).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: 'about',
          collectionName: 'pages',
        }),
      );
    });

    it('should store the backup of a new entry under the draft ID', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      vi.mocked(isDraftModified).mockReturnValue(true);
      interacted = true;

      const draft = {
        id: 'abc',
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: undefined,
        currentLocales: { en: true },
        currentSlugs: {},
        currentValues: { en: { title: 'New Post' } },
        files: {},
        interacted,
      };

      await saveBackup(draft);

      expect(mockBackupDB.put).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: '?_draft=abc',
          collectionName: 'posts',
        }),
      );
    });

    it('should store the entry the edits were made to, if it exists', async () => {
      vi.mocked(isDraftModified).mockReturnValue(true);

      const originalEntry = {
        id: 'posts/my-post',
        slug: 'my-post',
        locales: { en: { slug: 'my-post', path: 'posts/my-post.md', content: { title: 'A' } } },
      };

      const draft = {
        collectionName: 'posts',
        isNew: false,
        originalEntry,
        currentLocales: { en: true },
        currentSlugs: {},
        currentValues: { en: { title: 'B' } },
        files: {},
        interacted: true,
      };

      await saveBackup(draft);
      await saveBackup({ ...draft, isNew: true, originalEntry: undefined });

      const [[existing], [created]] = mockBackupDB.put.mock.calls;

      expect(existing.baseEntry).toEqual(originalEntry);
      // A copy, so that it isn’t tied to the draft
      expect(existing.baseEntry).not.toBe(originalEntry);
      expect(created).not.toHaveProperty('baseEntry');
    });

    it('should store whether the values came from the URL', async () => {
      vi.mocked(isDraftModified).mockReturnValue(true);

      const draft = {
        id: 'abc',
        collectionName: 'posts',
        isNew: true,
        currentValues: { en: { title: 'A' } },
        files: {},
        interacted: true,
      };

      await saveBackup({ ...draft, prefilled: true });
      await saveBackup({ ...draft, prefilled: false });

      const [[prefilled], [other]] = mockBackupDB.put.mock.calls;

      expect(prefilled.prefilled).toBe(true);
      expect(other).not.toHaveProperty('prefilled');
    });

    it('should store the folder chosen with the path editor', async () => {
      vi.mocked(isDraftModified).mockReturnValue(true);

      const draft = {
        collectionName: 'pages',
        originalEntry: { slug: 'about', subPath: 'about' },
        currentLocales: { en: true },
        currentSlugs: {},
        currentPath: 'company',
        currentValues: { en: { title: 'About' } },
        files: {},
        interacted: true,
      };

      await saveBackup(draft);
      // A collection without the `meta.path` option has no folder to store
      await saveBackup({ ...draft, currentPath: undefined });
      await saveBackup({ ...draft, pathPicked: true });

      const [[moved], [unmoved], [picked]] = mockBackupDB.put.mock.calls;

      expect(moved.currentPath).toBe('company');
      expect(moved).not.toHaveProperty('pathPicked');
      expect(unmoved).not.toHaveProperty('currentPath');
      expect(picked.pathPicked).toBe(true);
    });

    it('should store a new index file’s backup apart from a new entry’s', async () => {
      // The index file has fields of its own, so a new entry mustn’t be offered its backup, nor the
      // other way round
      vi.mocked(isDraftModified).mockReturnValue(true);

      const draft = {
        id: 'abc',
        collection: { name: 'posts', fields: [], index_file: { name: '_home' } },
        collectionName: 'posts',
        isIndexFile: true,
        originalEntry: undefined,
        currentLocales: { en: true },
        currentSlugs: {},
        currentValues: { en: { title: 'Home' } },
        files: {},
        interacted: true,
      };

      await saveBackup(draft);
      await saveBackup({ ...draft, isIndexFile: false });

      expect(mockBackupDB.put.mock.calls.map(([{ slug }]) => slug)).toEqual([
        '_home',
        '?_draft=abc',
      ]);
    });

    it('should store plain objects that IndexedDB can clone, not `$state` proxies', async () => {
      const { toRaw: actualToRaw } = await vi.importActual('@sveltia/utils/object');

      vi.mocked(toRaw).mockImplementation(actualToRaw);
      vi.mocked(isDraftModified).mockReturnValue(true);

      /**
       * Stand in for a `$state` proxy, which the test environment doesn’t create: Svelte resolves
       * to its server build here, where `$state()` returns the value as is.
       * @param {object} value Value to wrap.
       * @returns {object} Proxy.
       */
      const proxify = (value) => new Proxy(value, {});
      const file = new File(['x'], 'image.png', { type: 'image/png' });
      const randomValues = new Map([['undefined:uuid_short', 'abc123']]);

      const draft = proxify({
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: proxify({
          id: 'posts/my-post',
          slug: 'my-post',
          locales: proxify({ en: proxify({ slug: 'my-post', content: proxify({ title: 'A' }) }) }),
        }),
        currentLocales: proxify({ en: true, fr: false }),
        currentSlugs: proxify({ en: 'my-post' }),
        currentValues: proxify({ en: proxify({ title: 'My Post' }) }),
        files: proxify({
          'blob:http://localhost/abc': proxify({
            file,
            folder: proxify({ internalPath: 'img' }),
            replace: false,
            subfolderPath: 'products',
          }),
          'blob:http://localhost/def': proxify({
            file,
            folder: undefined,
            replace: false,
            nameTemplate: proxify({
              template: '{{slug}}-{{uuid_short}}',
              randomValues,
              dateTimeParts: proxify({ year: '2026' }),
            }),
            // The credit of a stock photo
            metadata: proxify({ credit: 'Photo by Jane' }),
          }),
        }),
        // Metadata edits made to a saved asset
        assetMetadata: proxify({
          'static/barn.jpg': proxify({ credit: 'Photo by Joe', alt: proxify({ en: 'A barn' }) }),
        }),
        interacted: true,
      });

      await saveBackup(draft);

      const [backup] = mockBackupDB.put.mock.calls[0];

      /**
       * Check whether the value or anything below it is a `Proxy`, which IndexedDB can’t clone.
       * @param {any} value Value to check.
       * @returns {boolean} Result.
       */
      const containsProxy = (value) =>
        isProxy(value) ||
        (!!value &&
          typeof value === 'object' &&
          !(value instanceof File) &&
          Object.values(value).some(containsProxy));

      expect(containsProxy(backup)).toBe(false);
      expect(backup.baseEntry).toEqual({
        id: 'posts/my-post',
        slug: 'my-post',
        locales: { en: { slug: 'my-post', content: { title: 'A' } } },
      });
      expect(backup.currentLocales).toEqual({ en: true, fr: false });
      expect(backup.currentValues).toEqual({ en: { title: 'My Post' } });
      expect(backup.files['blob:http://localhost/abc']).toEqual({
        file,
        folder: { internalPath: 'img' },
        replace: false,
        // Picked while browsing a subfolder in the asset picker, so it’s saved there on restore
        subfolderPath: 'products',
      });
      // The file name template is kept, along with its random values in a `Map`
      expect(backup.files['blob:http://localhost/def']).toEqual({
        file,
        folder: undefined,
        replace: false,
        nameTemplate: {
          template: '{{slug}}-{{uuid_short}}',
          randomValues: new Map([['undefined:uuid_short', 'abc123']]),
          dateTimeParts: { year: '2026' },
        },
        metadata: { credit: 'Photo by Jane' },
      });
      expect(backup.assetMetadata).toEqual({
        'static/barn.jpg': { credit: 'Photo by Joe', alt: { en: 'A barn' } },
      });
      expect(backup.files['blob:http://localhost/def'].nameTemplate.randomValues).not.toBe(
        randomValues,
      );
    });

    it('should keep a file without a folder as is', async () => {
      mockPrefs.useDraftBackup = true;
      vi.mocked(isDraftModified).mockReturnValue(true);
      interacted = true;

      const file = new File(['x'], 'doc.pdf', { type: 'application/pdf' });

      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        // A file added by a custom field, which is not tied to a folder
        files: { 'blob:http://localhost/def': { file, folder: undefined, replace: true } },
        interacted: true,
      };

      await saveBackup(draft);

      const [backup] = mockBackupDB.put.mock.calls[0];

      expect(backup.files['blob:http://localhost/def']).toEqual({
        file,
        folder: undefined,
        replace: true,
      });
    });

    it('should not save backup when user has not interacted with the editor', async () => {
      mockPrefs.useDraftBackup = true;
      vi.mocked(isDraftModified).mockReturnValue(true);
      interacted = false;

      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
        interacted,
      };

      await saveBackup(draft);

      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });

    it('should keep the backup while the user is asked whether to restore it', async () => {
      mockPrefs.useDraftBackup = true;
      // Nothing has been changed, which would otherwise delete the backup
      vi.mocked(isDraftModified).mockReturnValue(false);

      await saveBackup({
        collectionName: 'posts',
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        interacted: true,
        restorePending: true,
      });

      expect(mockBackupDB.delete).not.toHaveBeenCalled();
      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });

    it('should keep the backup of an unchanged entry someone else is editing', async () => {
      mockPrefs.useDraftBackup = true;
      vi.mocked(isDraftModified).mockReturnValue(false);

      const draft = {
        collectionName: 'posts',
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        interacted: true,
      };

      const key = /** @type {string} */ (getDraftLockKey(draft));

      Object.assign(entryLocks, {
        connection: 'mine',
        locks: { [key]: { key, user_id: 'u2', name: 'Bob', since: '', connection: 'theirs' } },
      });

      try {
        await saveBackup(draft);
      } finally {
        Object.assign(entryLocks, { connection: '', locks: {} });
      }

      expect(mockBackupDB.delete).not.toHaveBeenCalled();
    });

    it('should not save backup for a read-only entry', async () => {
      mockPrefs.useDraftBackup = true;
      vi.mocked(isDraftModified).mockReturnValue(true);

      const draft = {
        collection: { name: 'posts', readonly: true },
        collectionName: 'posts',
        fileName: undefined,
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
        interacted: true,
      };

      await saveBackup(draft);

      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });

    it('should not save backup for an entry stored in a file with the other entries', async () => {
      mockPrefs.useDraftBackup = true;
      vi.mocked(isDraftModified).mockReturnValue(true);

      // The slug is the position in the array, which another entry can take after a reorder
      const draft = {
        collectionName: 'members',
        fileName: undefined,
        originalEntry: { slug: '2', subPath: '2', arrayIndex: 2 },
        currentLocales: { _default: true },
        currentSlugs: { _default: '2' },
        currentValues: { _default: { name: 'Bob' } },
        files: {},
        interacted: true,
      };

      await saveBackup(draft);

      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });
  });

  describe('comparing the draft', () => {
    /**
     * Make a draft with reactive values.
     * @returns {any} Draft.
     */
    const makeDraft = () =>
      createState({
        collectionName: 'posts',
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        originalValues: { en: { title: 'Old' } },
        currentValues: { en: { title: 'New' } },
        files: {},
        interacted: true,
      });

    it('should compare snapshots rather than the reactive values', async () => {
      vi.mocked(isDraftModified).mockReturnValue(true);

      await saveBackup(makeDraft());

      const [[compared]] = vi.mocked(isDraftModified).mock.calls;

      expect(isProxy(compared.currentValues.en)).toBe(false);
      expect(isProxy(compared.originalValues.en)).toBe(false);
      expect(compared.currentValues.en).toEqual({ title: 'New' });
    });

    it('should compare only once for a draft someone else has taken over', async () => {
      const draft = makeDraft();
      const key = /** @type {string} */ (getDraftLockKey(draft));

      Object.assign(entryLocks, {
        connection: 'mine',
        locks: { [key]: { key, user_id: 'u2', name: 'Bob', since: '', connection: 'theirs' } },
      });
      vi.mocked(isDraftModified).mockReturnValue(true);

      try {
        await saveBackup(draft);
      } finally {
        Object.assign(entryLocks, { connection: '', locks: {} });
      }

      expect(mockBackupDB.put).toHaveBeenCalled();
      expect(isDraftModified).toHaveBeenCalledTimes(1);
    });
  });

  describe('entries sharing a slug', () => {
    // With the collection `path` option `{{year}}/{{slug}}`, both entries have the slug `hello`
    const entry2023 = { slug: 'hello', subPath: '2023/hello', locales: {} };
    const entry2024 = { slug: 'hello', subPath: '2024/hello', locales: {} };

    /**
     * Create a draft of the given entry.
     * @param {any} originalEntry Entry.
     * @returns {any} Draft.
     */
    const createDraft = (originalEntry) => ({
      collectionName: 'posts',
      isNew: false,
      originalEntry,
      currentLocales: { en: true },
      currentSlugs: { en: 'hello' },
      currentValues: { en: { title: originalEntry.subPath } },
      originalValues: { en: {} },
      files: {},
      interacted: true,
    });

    it('should store each entry’s backup under its own path', async () => {
      vi.mocked(isDraftModified).mockReturnValue(true);

      await saveBackup(createDraft(entry2023));
      await saveBackup(createDraft(entry2024));

      const [[first], [second]] = mockBackupDB.put.mock.calls;

      expect(first.slug).toBe('2023/hello');
      expect(second.slug).toBe('2024/hello');
    });

    it('should look up and discard only the entry’s own backup', async () => {
      mockBackupDB.get.mockResolvedValue({
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: '2024/hello',
        currentLocales: { en: true },
        currentSlugs: { en: 'hello' },
        currentValues: { en: { title: 'Edited' } },
        files: {},
        baseEntry: entry2024,
      });

      const promise = restoreBackupIfNeeded({ draft: createDraft(entry2024) });

      await vi.waitFor(() => expect(restoreDialogState.current?.resolve).toBeDefined());
      restoreDialogState.current.resolve(false);
      await promise;

      expect(mockBackupDB.get).toHaveBeenCalledWith(['posts', '2024/hello']);
      expect(mockBackupDB.delete).toHaveBeenCalledWith(['posts', '2024/hello']);
      expect(mockBackupDB.delete).not.toHaveBeenCalledWith(['posts', 'hello']);
    });

    describe('backup made from another entry', () => {
      // A backup stored under the slug, before the backups were keyed by the path, which another
      // entry’s path can be the same as
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'hello',
        currentLocales: { en: true },
        currentSlugs: { en: 'hello' },
        currentValues: { en: { title: 'Edited' } },
        files: {},
        baseEntry: entry2023,
      };

      const helloEntry = { slug: 'hello', subPath: 'hello', locales: {} };

      it('should not be offered to restore', async () => {
        mockBackupDB.get.mockResolvedValue(backup);
        restoreDialogState.current = { show: false };

        const draft = createDraft(helloEntry);

        await restoreBackupIfNeeded({ draft });

        expect(mockBackupDB.get).toHaveBeenCalledWith(['posts', 'hello']);
        expect(restoreDialogState.current.show).toBe(false);
        expect(draft.originalEntry).toBe(helloEntry);
        // It’s not the draft’s to discard
        expect(mockBackupDB.delete).not.toHaveBeenCalled();
      });

      it('should not show the toast', async () => {
        mockBackupDB.get.mockResolvedValue(backup);

        await showBackupToastIfNeeded(createDraft(helloEntry));

        expect(backupToastState.current.saved).toBe(false);
      });

      it('should be found by the entry it was made from', async () => {
        mockBackupDB.get.mockResolvedValue(backup);

        await showBackupToastIfNeeded(createDraft({ ...helloEntry, subPath: '2023/hello' }));

        expect(backupToastState.current.saved).toBe(true);
      });
    });
  });

  describe('stores', () => {
    it('should initialize restoreDialogState with show: false', async () => {
      expect(restoreDialogState.current).toEqual({ show: false });
    });

    it('should initialize backupToastState with default state', async () => {
      expect(backupToastState.current).toEqual({
        saved: false,
        restored: false,
        deleted: false,
      });
    });
  });

  describe('draft lock while the restore dialog is open', () => {
    // @see https://github.com/sveltia/sveltia-cms/issues/566
    const backup = {
      timestamp: new Date(),
      cmsConfigVersion: 'v1.0.0',
      collectionName: 'posts',
      slug: 'my-post',
      currentLocales: { en: true },
      currentSlugs: { en: 'my-post' },
      currentValues: { en: { title: 'Backup' } },
      files: {},
    };

    /**
     * Create a draft of an existing entry.
     * @returns {any} Draft.
     */
    const createDraft = () => ({
      collectionName: 'posts',
      fileName: undefined,
      originalEntry: { slug: 'my-post', subPath: 'my-post' },
      currentLocales: { en: true },
      currentSlugs: { en: 'my-post' },
      currentValues: { en: { title: 'Current' } },
      originalValues: { en: {} },
      files: {},
      interacted: false,
    });

    it.each([
      ['restored', true],
      ['discarded', false],
      ['left unanswered', undefined],
    ])('should lock the draft until the backup is %s', async (_label, answer) => {
      mockBackupDB.get.mockResolvedValue(backup);

      const draft = createDraft();
      const promise = restoreBackupIfNeeded({ draft });

      await vi.waitFor(() => expect(restoreDialogState.current.show).toBe(true));
      expect(draft.restorePending).toBe(true);
      restoreDialogState.current.resolve(answer);
      await promise;
      expect(draft.restorePending).toBe(false);
      expect(draft.currentValues.en.title).toBe(answer ? 'Backup' : 'Current');
    });

    it('should unlock the draft even if the restore fails', async () => {
      mockBackupDB.get.mockResolvedValue(backup);
      mockBackupDB.delete.mockRejectedValueOnce(new Error('Failed'));

      const draft = createDraft();
      const promise = restoreBackupIfNeeded({ draft });

      await vi.waitFor(() => expect(restoreDialogState.current.show).toBe(true));
      restoreDialogState.current.resolve(false);
      await expect(promise).rejects.toThrow('Failed');
      expect(draft.restorePending).toBe(false);
    });

    it('should not ask about the backup of a draft replaced while it was looked up', async () => {
      /**
       * Resolve the first backup lookup.
       * @type {(value: any) => void}
       */
      let resolveLookup = () => {};

      mockBackupDB.get.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLookup = resolve;
          }),
      );
      mockBackupDB.get.mockResolvedValueOnce(undefined);

      const staleDraft = createDraft();
      const stale = restoreBackupIfNeeded({ draft: staleDraft });

      // Another entry is opened before the first lookup is done
      await restoreBackupIfNeeded({ draft: createDraft() });
      resolveLookup(backup);
      await stale;

      expect(restoreDialogState.current.show).toBe(false);
      expect(staleDraft.restorePending).toBeUndefined();
    });

    it('should close a dialog left open for a draft that has been replaced', async () => {
      const resolve = vi.fn();

      restoreDialogState.current = { show: true, timestamp: new Date(), resolve };
      mockBackupDB.get.mockResolvedValue(undefined);

      await restoreBackupIfNeeded({ draft: createDraft() });
      expect(restoreDialogState.current.show).toBe(false);
      expect(resolve).toHaveBeenCalledWith();
      expect(mockBackupDB.delete).not.toHaveBeenCalled();

      // A dialog without a resolver is just closed
      restoreDialogState.current = { show: true };
      await restoreBackupIfNeeded({ draft: createDraft() });
      expect(restoreDialogState.current.show).toBe(false);
    });

    it('should not lock a draft without a backup', async () => {
      mockBackupDB.get.mockResolvedValue(undefined);

      const draft = createDraft();

      await restoreBackupIfNeeded({ draft });
      expect(draft.restorePending).toBeUndefined();
    });
  });

  describe('restoreBackupIfNeeded', () => {
    /**
     * Create a draft to restore a backup to.
     * @param {object} [override] Override properties for the draft.
     * @returns {any} Draft.
     */
    const createRestoreDraft = (override = {}) => ({
      collectionName: 'posts',
      fileName: undefined,
      originalEntry: { slug: 'my-post', subPath: 'my-post' },
      currentLocales: { en: true },
      currentSlugs: { en: 'my-post' },
      currentValues: { en: {} },
      originalValues: { en: {} },
      files: {},
      interacted: false,
      ...override,
    });

    it('should not restore if preference is disabled', async () => {
      mockPrefs.useDraftBackup = false;

      await restoreBackupIfNeeded({ draft: createRestoreDraft() });

      expect(mockBackupDB.get).not.toHaveBeenCalled();
    });

    it('should leave the backup alone for a read-only entry', async () => {
      mockPrefs.useDraftBackup = true;

      await restoreBackupIfNeeded({
        draft: createRestoreDraft({ collection: { name: 'posts', readonly: true } }),
      });

      expect(mockBackupDB.get).not.toHaveBeenCalled();
    });

    it('should not restore to an entry stored in a file with the other entries', async () => {
      mockPrefs.useDraftBackup = true;

      await restoreBackupIfNeeded({
        draft: createRestoreDraft({ originalEntry: { slug: '2', subPath: '2', arrayIndex: 2 } }),
      });

      expect(mockBackupDB.get).not.toHaveBeenCalled();
    });

    it('should default to enabled when useDraftBackup is undefined', async () => {
      mockPrefs.useDraftBackup = undefined;

      mockBackupDB.get.mockResolvedValue(undefined);

      await restoreBackupIfNeeded({ draft: createRestoreDraft() });

      // Should proceed to check for backup since useDraftBackup defaults to true
      expect(mockBackupDB.get).toHaveBeenCalledWith(['posts', 'my-post']);
    });

    it('should not restore if backup does not exist', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';

      mockBackupDB.get.mockResolvedValue(undefined);

      await restoreBackupIfNeeded({ draft: createRestoreDraft() });

      expect(mockBackupDB.get).toHaveBeenCalledWith(['posts', 'my-post']);
    });

    it('should create display URLs only for the files a restored value refers to', async () => {
      const { createDisplayBlobURL } = await import('$lib/services/assets/info');

      const svg = new File(['<svg><script>alert(1)</script></svg>'], 'a.svg', {
        type: 'image/svg+xml',
      });

      const unused = new File(['<svg/>'], 'b.svg', { type: 'image/svg+xml' });
      const png = new File(['png'], 'c.png', { type: 'image/png' });
      const urls = new Map([svg, unused, png].map((file, i) => [file, `blob:x/${i}`]));

      const createObjectURL = vi
        .spyOn(URL, 'createObjectURL')
        .mockImplementation((blob) => /** @type {string} */ (urls.get(/** @type {File} */ (blob))));

      mockBackupDB.get.mockResolvedValue({
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: {
          en: { image: 'blob:http://localhost/old1', photo: 'blob:http://localhost/old3' },
        },
        files: {
          'blob:http://localhost/old1': { file: svg },
          'blob:http://localhost/old2': { file: unused },
          'blob:http://localhost/old3': { file: png },
        },
      });

      const draft = createRestoreDraft();

      try {
        const promise = restoreBackupIfNeeded({ draft });

        await vi.waitFor(() => expect(restoreDialogState.current?.resolve).toBeDefined());
        restoreDialogState.current.resolve(true);
        await promise;

        // The helper makes an SVG image’s URL point to a wrapper that can’t run script, see
        // `getDisplayBlob()`, while the file itself is what gets saved. A file no value refers to
        // gets no URL at all, so there’s nothing to release
        expect(createDisplayBlobURL).toHaveBeenCalledTimes(2);
        expect(createDisplayBlobURL).toHaveBeenCalledWith(svg);
        expect(createDisplayBlobURL).toHaveBeenCalledWith(png);
        expect(createDisplayBlobURL).not.toHaveBeenCalledWith(unused);
        expect(draft.currentValues.en).toEqual({ image: 'blob:x/0', photo: 'blob:x/2' });
        expect(draft.files).toEqual({
          'blob:x/0': { file: svg },
          'blob:x/2': { file: png },
        });
      } finally {
        createObjectURL.mockRestore();
      }
    });

    it('should show restore dialog and restore backup when user confirms', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
      };

      mockBackupDB.get.mockResolvedValue(backup);

      const promise = restoreBackupIfNeeded({ draft: createRestoreDraft() });

      // Wait a bit for promise to start
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });

      // Simulate user confirming restore
      const dialogState = restoreDialogState.current;

      if (dialogState?.resolve) {
        dialogState.resolve(true);
      }

      await promise;

      // Check that toast state was updated
      const toastState = backupToastState.current;

      expect(toastState).toEqual({
        saved: false,
        restored: true,
        deleted: false,
      });
    });

    it.each([
      ['a new entry the user has come back to', { id: 'abc', originalEntry: undefined }, undefined],
      ['an entry opened from its draft in the list', {}, true],
      // Shown read-only, so it isn’t replaced by a blank draft once it can be edited
      [
        'a read-only new entry',
        { id: 'abc', originalEntry: undefined, collection: { name: 'posts', readonly: true } },
        undefined,
      ],
    ])('should restore the backup of %s without asking', async (_label, override, confirmed) => {
      cmsConfigVersion.current = 'v1.0.0';
      restoreDialogState.current = { show: false };
      mockBackupDB.get.mockResolvedValue({
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'any',
        currentLocales: { en: true },
        currentSlugs: {},
        currentValues: { en: { title: 'Restored' } },
        files: {},
      });

      const draft = createRestoreDraft(override);

      await restoreBackupIfNeeded({ draft, confirmed });

      expect(restoreDialogState.current.show).toBe(false);
      expect(draft.currentValues.en.title).toBe('Restored');
      expect(draft.interacted).toBe(true);
      expect(draft.restorePending).toBe(false);
      expect(mockBackupDB.delete).not.toHaveBeenCalled();
      expect(backupToastState.current.restored).toBe(true);
    });

    it('should warn before restoring a backup made with another configuration', async () => {
      cmsConfigVersion.current = 'v2.0.0';
      mockBackupDB.get.mockResolvedValue({
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: '?_draft=abc',
        currentLocales: { en: true, fr: true },
        currentSlugs: {},
        currentValues: { en: { title: 'Restored' }, fr: { title: 'Restauré' } },
        files: {},
      });

      const draft = createRestoreDraft({
        id: 'abc',
        collection: { name: 'posts' },
        originalEntry: undefined,
        originalLocales: { en: true },
        defaultLocale: 'en',
        fields: [{ name: 'title', widget: 'string' }],
      });

      const promise = restoreBackupIfNeeded({ draft, confirmed: true });

      await vi.waitFor(() => expect(restoreDialogState.current.show).toBe(true));
      expect(restoreDialogState.current.outdated).toBe(true);
      // Nothing can be typed in the blank draft meanwhile, which would replace the backup
      expect(draft.restorePending).toBe(true);

      restoreDialogState.current.resolve?.(true);
      await promise;

      expect(draft.currentValues.en.title).toBe('Restored');
      // The locale is no longer in the configuration
      expect(Object.keys(draft.currentValues)).toEqual(['en']);
    });

    it('should delete backup when user cancels restore', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
      };

      mockBackupDB.get.mockResolvedValue(backup);

      const promise = restoreBackupIfNeeded({ draft: createRestoreDraft() });

      // Wait a bit for promise to start
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });

      // Simulate user canceling restore
      const dialogState = restoreDialogState.current;

      if (dialogState?.resolve) {
        dialogState.resolve(false);
      }

      await promise;

      expect(mockBackupDB.delete).toHaveBeenCalledWith(['posts', 'my-post']);

      // Check that toast state was updated
      const toastState = backupToastState.current;

      expect(toastState).toEqual({
        saved: false,
        restored: false,
        deleted: true,
      });
    });

    it('should handle file collection with fileName', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';

      mockBackupDB.get.mockResolvedValue(undefined);

      await restoreBackupIfNeeded({
        draft: createRestoreDraft({ collectionName: 'pages', fileName: 'about' }),
      });

      expect(mockBackupDB.get).toHaveBeenCalledWith(['pages', 'about']);
    });

    it('should return early when dialog is dismissed without selecting an option', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
      };

      mockBackupDB.get.mockResolvedValue(backup);

      const promise = restoreBackupIfNeeded({ draft: createRestoreDraft() });

      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });

      // Simulate dialog being dismissed (resolve with undefined)
      const dialogState = restoreDialogState.current;

      if (dialogState?.resolve) {
        dialogState.resolve(undefined);
      }

      await promise;

      // Neither restore nor delete should have been called
      expect(mockBackupDB.delete).not.toHaveBeenCalled();
      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });
  });

  describe('showBackupToastIfNeeded', () => {
    it('should not show toast if preference is disabled', async () => {
      mockPrefs.useDraftBackup = false;

      await showBackupToastIfNeeded(undefined);

      expect(mockBackupDB.get).not.toHaveBeenCalled();
    });

    it('should default to enabled when useDraftBackup is undefined', async () => {
      mockPrefs.useDraftBackup = undefined;

      await showBackupToastIfNeeded(null);

      // Should proceed past the pref check (draft is null so no DB call)
      expect(mockBackupDB.get).not.toHaveBeenCalled();
    });

    it('should not show toast if no draft exists', async () => {
      mockPrefs.useDraftBackup = true;

      await showBackupToastIfNeeded(null);

      expect(mockBackupDB.get).not.toHaveBeenCalled();
    });

    it('should not show toast if toast already saved', async () => {
      mockPrefs.useDraftBackup = true;
      backupToastState.current = { saved: true, restored: false, deleted: false };

      await showBackupToastIfNeeded({
        collectionName: 'posts',
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
      });

      expect(mockBackupDB.get).not.toHaveBeenCalled();
    });

    it('should show toast when backup exists', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      backupToastState.current = { saved: false, restored: false, deleted: false };

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'My Post' } },
        files: {},
      };

      mockBackupDB.get.mockResolvedValue(backup);

      await showBackupToastIfNeeded({
        collectionName: 'posts',
        originalEntry: { slug: 'my-post', subPath: 'my-post' },
      });

      expect(mockBackupDB.get).toHaveBeenCalledWith(['posts', 'my-post']);
      // The backupToastState.set is called when backup exists, covering line 263
    });

    it('should not show toast when backup does not exist (null)', async () => {
      // Covers the false branch of `if (backup) {` at line 263
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      backupToastState.current = { saved: false, restored: false, deleted: false };

      mockBackupDB.get.mockResolvedValue(null);

      await showBackupToastIfNeeded({
        collectionName: 'posts',
        originalEntry: { slug: 'no-backup-post', subPath: 'no-backup-post' },
      });

      expect(mockBackupDB.get).toHaveBeenCalledWith(['posts', 'no-backup-post']);
      // When backup is null, backupToastState.set should NOT be called
    });

    it('should handle entry with no originalEntry (new entry)', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      backupToastState.current = { saved: false, restored: false, deleted: false };

      mockBackupDB.get.mockResolvedValue(null);

      await showBackupToastIfNeeded({
        id: 'abc',
        collectionName: 'posts',
        originalEntry: undefined,
      });

      expect(mockBackupDB.get).toHaveBeenCalledWith(['posts', '?_draft=abc']);
    });

    it('should look up the backup of a file entry whose file doesn’t exist yet by file name', async () => {
      mockPrefs.useDraftBackup = true;
      cmsConfigVersion.current = 'v1.0.0';
      backupToastState.current = { saved: false, restored: false, deleted: false };

      mockBackupDB.get.mockResolvedValue({
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'pages',
        slug: 'about',
      });

      await showBackupToastIfNeeded({
        collectionName: 'pages',
        fileName: 'about',
        originalEntry: undefined,
      });

      expect(mockBackupDB.get).toHaveBeenCalledWith(['pages', 'about']);
      expect(backupToastState.current.saved).toBe(true);
    });
  });

  describe('resetBackupToastState', () => {
    it('should reset toast state to default', () => {
      // First set some values
      backupToastState.current = { saved: true, restored: true, deleted: true };

      // Reset
      resetBackupToastState();

      const state = backupToastState.current;

      expect(state).toEqual({
        saved: false,
        restored: false,
        deleted: false,
      });
    });
  });

  describe('scheduleBackup', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.mocked(isDraftModified).mockReturnValue(true);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    /**
     * Create a draft the user has interacted with.
     * @param {string} title Title.
     * @returns {any} Draft.
     */
    const createDraft = (title) => ({
      collectionName: 'posts',
      fileName: undefined,
      originalEntry: { slug: 'test-post', subPath: 'test-post' },
      currentLocales: { en: true },
      currentSlugs: { en: 'test-post' },
      currentValues: { en: { title } },
      files: {},
      interacted: true,
    });

    it('should save a backup once the draft has settled', async () => {
      scheduleBackup(createDraft('Hello'));

      expect(mockBackupDB.put).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(600);

      expect(mockBackupDB.put).toHaveBeenCalledWith(
        expect.objectContaining({ currentValues: { en: { title: 'Hello' } } }),
      );
    });

    it('should save a scheduled backup right away, once', async () => {
      await flushBackup();
      expect(mockBackupDB.put).not.toHaveBeenCalled();

      scheduleBackup(createDraft('Hello'));
      await flushBackup();
      expect(mockBackupDB.put).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(600);
      await flushBackup();
      expect(mockBackupDB.put).toHaveBeenCalledOnce();
    });

    it('should log a failure to save a scheduled backup', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      mockBackupDB.put.mockRejectedValueOnce(new Error('Quota'));
      scheduleBackup(createDraft('Hello'));
      await expect(flushBackup()).resolves.toBeUndefined();
      expect(consoleErrorSpy).toHaveBeenCalledOnce();
      consoleErrorSpy.mockRestore();
    });

    it('should only save the latest of the drafts scheduled in a row', async () => {
      scheduleBackup(createDraft('Hel'));
      await vi.advanceTimersByTimeAsync(300);
      scheduleBackup(createDraft('Hello'));
      await vi.advanceTimersByTimeAsync(600);

      expect(mockBackupDB.put).toHaveBeenCalledTimes(1);
      expect(mockBackupDB.put).toHaveBeenCalledWith(
        expect.objectContaining({ currentValues: { en: { title: 'Hello' } } }),
      );
    });

    it('should drop a pending backup when the draft is gone', async () => {
      scheduleBackup(createDraft('Hello'));
      scheduleBackup(null);
      await vi.advanceTimersByTimeAsync(600);

      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });
  });

  describe('cancelBackup', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.mocked(isDraftModified).mockReturnValue(true);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should drop a pending backup', async () => {
      scheduleBackup({
        collectionName: 'posts',
        originalEntry: { slug: 'test-post', subPath: 'test-post' },
        currentValues: { en: { title: 'Hello' } },
        files: {},
        interacted: true,
      });
      cancelBackup();
      await vi.advanceTimersByTimeAsync(600);

      expect(mockBackupDB.put).not.toHaveBeenCalled();
    });

    it('should do nothing when no backup is pending', () => {
      expect(() => cancelBackup()).not.toThrow();
    });
  });
});
