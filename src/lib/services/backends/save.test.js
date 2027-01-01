import { beforeEach, describe, expect, test, vi } from 'vitest';

import { assetMetadataFiles, getAssetMetadata } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { backend } from '$lib/services/backends';
import { changeSet } from '$lib/services/backends/branch-selection';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import {
  clearLoadedFiles,
  getLoadedSha,
  setLoadedFiles,
} from '$lib/services/backends/git/shared/loaded-files';
import { checkForRemoteChanges, suspendChecksWhile } from '$lib/services/backends/refresh';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { combineArrayFileChanges, createArrayFileEntries } from '$lib/services/contents/file/array';
import { entryTemplateFiles } from '$lib/services/contents/templates';
import { lastCommitPublishHint, productionSHA, siteBuildTracked } from '$lib/services/deployments';
import { syncChangeSetRequest } from '$lib/services/workflow/operations';
import { createMockAssetFolder } from '$lib/test/factories';

import { getCommitAuthor, saveChanges, updateCache, updateStores } from './save.js';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * AssetKind,
 * CommitAction,
 * CommitOptions,
 * CommitType,
 * Entry,
 * FileChange,
 * } from '$lib/types/private.js'
 */

// Mock external dependencies
vi.mock('$lib/services/workflow/operations', () => ({
  syncChangeSetRequest: vi.fn(async () => {}),
}));

vi.mock('@sveltia/utils/storage', () => ({
  IndexedDB: vi.fn(() => ({
    delete: vi.fn(),
    set: vi.fn(),
  })),
}));

vi.mock('$lib/services/assets/state', () => ({
  allAssets: { current: [] },
}));

vi.mock('$lib/services/assets/info', () => ({
  cacheAssetBlob: vi.fn(async (asset, blob) => {
    asset.blobURL ??= 'blob:http://localhost/display-url';

    return blob;
  }),
}));

vi.mock('$lib/services/backends', () => ({
  backend: { current: undefined },
}));

vi.mock('$lib/services/backends/commit-prompt', () => ({
  promptCommitMessage: vi.fn(async (_changes, options) => options),
}));

vi.mock('$lib/services/backends/git/shared/head', () => ({
  repositoryHead: { current: '' },
}));

vi.mock('$lib/services/backends/refresh', () => ({
  checkForRemoteChanges: vi.fn(),
  suspendChecksWhile: vi.fn((commit) => commit()),
}));

vi.mock('$lib/services/contents', () => ({
  allEntries: { current: [] },
}));

vi.mock('$lib/services/contents/file/array', () => ({
  combineArrayFileChanges: vi.fn(),
  createArrayFileEntries: vi.fn(),
}));

const mockUserState = vi.hoisted(() => ({
  account: /** @type {any} */ ({
    name: 'Test User',
    email: 'test@example.com',
    id: 'user123',
    login: 'testuser',
  }),
}));

vi.mock('$lib/services/user/account.svelte', () => ({
  user: mockUserState,
}));

const mockPrefs = vi.hoisted(() => ({ devModeEnabled: false }));

vi.mock('$lib/services/user/prefs.svelte', () => ({
  prefs: mockPrefs,
}));

vi.mock('$lib/services/utils/file', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getByteSize: vi.fn(() => 1024),
}));

vi.mock('$lib/services/workflow/operations', () => ({
  syncChangeSetRequest: vi.fn(async () => {}),
}));

vi.mock('@sveltia/utils/storage');

describe('save', () => {
  const mockCommitChanges = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    clearLoadedFiles();
    vi.mocked(suspendChecksWhile).mockImplementation((commit) => commit());
    vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => options);
    vi.mocked(combineArrayFileChanges).mockImplementation(async (changes) => ({
      changes,
      arrayFileUpdates: [],
    }));
    vi.mocked(createArrayFileEntries).mockReturnValue({ entries: [], savedEntries: new Map() });
    repositoryHead.current = '';
    cmsConfig.current = undefined;
    mockPrefs.devModeEnabled = false;
    mockUserState.account = {
      name: 'Test User',
      email: 'test@example.com',
      id: 'user123',
      login: 'testuser',
    };

    /** @type {any} */ (backend).current = {
      commitChanges: mockCommitChanges,
      repository: { databaseName: 'test-db' },
    };

    mockCommitChanges.mockResolvedValue({
      sha: 'commit123',
      date: new Date('2023-01-01T12:00:00Z'),
      files: {},
    });
  });

  describe('getCommitAuthor', () => {
    test('should return commit author when user has name and email', () => {
      mockUserState.account = {
        name: 'John Doe',
        email: 'john@example.com',
        id: 'user123',
        login: 'johndoe',
      };

      const result = getCommitAuthor();

      expect(result).toEqual({
        name: 'John Doe',
        email: 'john@example.com',
        id: 'user123',
        login: 'johndoe',
      });
    });

    test.each([
      [
        'the login in place of a missing name',
        { name: null, email: 'john@example.com', login: 'johndoe' },
        { name: 'johndoe', email: 'john@example.com', login: 'johndoe' },
      ],
      [
        'an empty email when there is none',
        { name: 'John Doe', email: null, login: 'johndoe' },
        { name: 'John Doe', email: '', login: 'johndoe' },
      ],
      [
        'the login when there is neither name nor email',
        { name: '', email: '', login: 'johndoe' },
        { name: 'johndoe', email: '', login: 'johndoe' },
      ],
      [
        'only the email',
        { email: 'john@example.com' },
        { name: '', email: 'john@example.com', login: undefined },
      ],
      [
        'what the commit carries, over the account’s own',
        {
          name: 'John',
          email: 'john@example.com',
          login: 'johndoe',
          commitAuthor: { mode: 'user', name: 'John Doe', email: 'john@noreply.example.com' },
        },
        { name: 'John Doe', email: 'john@noreply.example.com', login: 'johndoe' },
      ],
      [
        'the account’s own where the commit author is empty',
        {
          name: 'John',
          email: 'john@example.com',
          commitAuthor: { mode: 'bot', name: '', email: '' },
        },
        { name: 'John', email: 'john@example.com', login: undefined },
      ],
    ])('should return %s', (_, account, expected) => {
      mockUserState.account = account;

      expect(getCommitAuthor()).toEqual({ ...expected, id: undefined });
    });

    test('should return undefined when user has no name, login or email', () => {
      mockUserState.account = { backendName: 'local' };

      expect(getCommitAuthor()).toBeUndefined();
    });

    test('should return undefined when user is null', () => {
      mockUserState.account = null;

      const result = getCommitAuthor();

      expect(result).toBeUndefined();
    });
  });

  describe('updateCache', () => {
    /** @type {any} */
    let mockCacheDB;

    beforeEach(async () => {
      mockCacheDB = {
        get: vi.fn(),
        delete: vi.fn(),
        set: vi.fn(),
      };

      /** @type {any} */ (backend).current = {
        repository: { databaseName: 'test-db' },
      };

      // Get the mocked IndexedDB constructor
      const { IndexedDB } = await import('@sveltia/utils/storage');

      // Create a mock constructor class that returns our mockCacheDB
      /**
       * Mock IndexedDB constructor.
       * @returns {object} Mock cache database instance.
       */
      function MockIndexedDB() {
        return mockCacheDB;
      }

      // Replace the IndexedDB mock implementation
      vi.mocked(IndexedDB).mockImplementation(MockIndexedDB);
    });

    test('should not touch the record of the files the stores reflect', async () => {
      setLoadedFiles([{ path: 'a.md', sha: 'a1' }]);

      await updateCache({
        changes: [{ action: /** @type {CommitAction} */ ('update'), path: 'a.md', data: 'a' }],
        commit: {
          sha: 'commit-sha',
          files: { 'a.md': { sha: 'a2' } },
          author: undefined,
          date: new Date(),
        },
      });

      expect(mockCacheDB.set).toHaveBeenCalled();
      expect(getLoadedSha('a.md')).toBe('a1');
    });

    test('should return early when no database name is available', async () => {
      /** @type {any} */ (backend).current = {
        repository: {},
      };

      await updateCache({
        changes: [],
        commit: { sha: 'commit-sha', files: {}, author: undefined, date: new Date() },
      });

      // Test passes if no error is thrown
    });

    test('should not write into a cache that reflects another branch', async () => {
      /** @type {any} */ (backend).current = {
        repository: { databaseName: 'test-db', branch: 'main' },
      };
      mockCacheDB.get.mockImplementation(async (/** @type {string} */ key) =>
        key === 'branch' ? 'staging' : undefined,
      );

      await updateCache({
        changes: [{ action: /** @type {CommitAction} */ ('create'), path: 'a.md', data: 'a' }],
        commit: {
          sha: 'commit-sha',
          files: { 'a.md': { sha: 'a' } },
          author: undefined,
          date: new Date(),
        },
      });

      expect(mockCacheDB.set).not.toHaveBeenCalled();
      expect(mockCacheDB.delete).not.toHaveBeenCalled();
    });

    test('should return early when backend is null', async () => {
      /** @type {any} */ (backend).current = null;

      await updateCache({
        changes: [],
        commit: { sha: 'commit-sha', files: {}, author: undefined, date: new Date() },
      });

      // Test passes if no error is thrown
    });

    test('should cache an asset without text, so a later fetch knows its SHA', async () => {
      const date = new Date();
      const author = { name: 'Test User', email: 'test@example.com' };

      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'images/photo.jpg',
          data: new File(['fake image data'], 'photo.jpg'),
        },
      ];

      await updateCache({
        changes,
        commit: {
          sha: 'commit-sha',
          files: { 'images/photo.jpg': { sha: 'asset-sha' } },
          author,
          date,
        },
      });

      expect(mockCacheDB.delete).not.toHaveBeenCalled();
      expect(mockCacheDB.set).toHaveBeenCalledWith('images/photo.jpg', {
        sha: 'asset-sha',
        size: 1024,
        text: undefined,
        meta: { commitAuthor: author, commitDate: date },
      });
    });

    test('should keep the size of an asset moved without its data', async () => {
      const date = new Date();

      mockCacheDB.get.mockImplementation(async (/** @type {string} */ path) =>
        path === 'images/old.jpg' ? { sha: 'asset-sha', size: 2048, meta: {} } : undefined,
      );

      await updateCache({
        changes: [
          {
            action: 'move',
            path: 'images/new.jpg',
            previousPath: 'images/old.jpg',
            previousSha: 'asset-sha',
          },
          // Nothing is known about this one, so it’s left for the next load to fetch
          {
            action: 'move',
            path: 'images/b.jpg',
            previousPath: 'images/a.jpg',
            previousSha: 'a-sha',
          },
        ],
        commit: {
          sha: 'commit-sha',
          files: {
            'images/new.jpg': { sha: 'asset-sha' },
            'images/b.jpg': { sha: 'a-sha' },
          },
          author: undefined,
          date,
        },
      });

      expect(mockCacheDB.delete).toHaveBeenCalledWith('images/old.jpg');
      expect(mockCacheDB.delete).toHaveBeenCalledWith('images/a.jpg');
      expect(mockCacheDB.set).toHaveBeenCalledExactlyOnceWith('images/new.jpg', {
        sha: 'asset-sha',
        size: 2048,
        text: undefined,
        meta: { commitAuthor: undefined, commitDate: date },
      });
    });

    test('should cache a file without a slug', async () => {
      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'config.yml',
          data: 'backend:\n  name: github',
        },
      ];

      await updateCache({
        changes,
        commit: { sha: 'commit-sha', files: {}, author: undefined, date: new Date() },
      });

      expect(mockCacheDB.delete).not.toHaveBeenCalled();
      expect(mockCacheDB.set).toHaveBeenCalledWith(
        'config.yml',
        expect.objectContaining({ sha: undefined, text: 'backend:\n  name: github' }),
      );
    });

    test('should delete file from cache when action is delete', async () => {
      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('delete'),
          path: 'posts/old-post.md',
          slug: 'old-post',
          data: '# Old Post',
        },
      ];

      await updateCache({
        changes,
        commit: { sha: 'commit-sha', files: {}, author: undefined, date: new Date() },
      });

      expect(mockCacheDB.delete).toHaveBeenCalledWith('posts/old-post.md');
      expect(mockCacheDB.set).not.toHaveBeenCalled();
    });

    test('should delete previous file and set new file when action is move', async () => {
      const commitDate = new Date('2023-01-01T12:00:00Z');
      const commitAuthor = { name: 'Test User', email: 'test@example.com' };

      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('move'),
          path: 'posts/new-path.md',
          previousPath: 'posts/old-path.md',
          slug: 'test-post',
          data: '# Test Post',
        },
      ];

      const commit = {
        sha: 'commit-sha',
        files: {
          'posts/new-path.md': { sha: 'abc123' },
        },
        author: commitAuthor,
        date: commitDate,
      };

      await updateCache({ changes, commit });

      expect(mockCacheDB.delete).toHaveBeenCalledWith('posts/old-path.md');
      expect(mockCacheDB.set).toHaveBeenCalledWith('posts/new-path.md', {
        sha: 'abc123',
        size: 1024,
        text: '# Test Post',
        meta: { commitAuthor, commitDate },
      });
    });

    test('should set file in cache when action is create or update', async () => {
      const commitDate = new Date('2023-01-01T12:00:00Z');
      const commitAuthor = { name: 'Test User', email: 'test@example.com' };

      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'posts/new-post.md',
          slug: 'new-post',
          data: '# New Post\nContent here',
        },
        {
          action: /** @type {CommitAction} */ ('update'),
          path: 'posts/existing-post.md',
          slug: 'existing-post',
          data: '# Updated Post\nUpdated content',
        },
      ];

      const commit = {
        sha: 'commit-sha',
        files: {
          'posts/new-post.md': { sha: 'def456' },
          'posts/existing-post.md': { sha: 'ghi789' },
        },
        author: commitAuthor,
        date: commitDate,
      };

      await updateCache({ changes, commit });

      expect(mockCacheDB.set).toHaveBeenCalledWith('posts/new-post.md', {
        sha: 'def456',
        size: 1024,
        text: '# New Post\nContent here',
        meta: { commitAuthor, commitDate },
      });

      expect(mockCacheDB.set).toHaveBeenCalledWith('posts/existing-post.md', {
        sha: 'ghi789',
        size: 1024,
        text: '# Updated Post\nUpdated content',
        meta: { commitAuthor, commitDate },
      });
    });

    test('should handle missing file information in commit', async () => {
      const commitDate = new Date('2023-01-01T12:00:00Z');
      const commitAuthor = { name: 'Test User', email: 'test@example.com' };

      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'posts/new-post.md',
          slug: 'new-post',
          data: '# New Post',
        },
      ];

      const commit = {
        sha: 'commit-sha',
        files: {}, // No file information
        author: commitAuthor,
        date: commitDate,
      };

      await updateCache({ changes, commit });

      expect(mockCacheDB.set).toHaveBeenCalledWith('posts/new-post.md', {
        sha: undefined,
        size: 1024,
        text: '# New Post',
        meta: { commitAuthor, commitDate },
      });
    });
  });

  describe('updateStores', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    test('should record the SHAs of the files the user has committed', () => {
      setLoadedFiles([
        { path: 'a.md', sha: 'a1' },
        { path: 'b.md', sha: 'b1' },
        { path: 'c.md', sha: 'c1' },
      ]);

      updateStores({
        changes: [
          { action: 'create', path: 'd.md', data: 'd' },
          { action: 'update', path: 'a.md', data: 'a' },
          { action: 'move', path: 'e.md', previousPath: 'b.md', data: 'b' },
          { action: 'delete', path: 'c.md' },
        ],
        savedEntries: [],
        savedAssets: [],
        files: { 'd.md': { sha: 'd1' }, 'a.md': { sha: 'a2' }, 'e.md': { sha: 'e1' } },
      });

      expect(['a.md', 'b.md', 'c.md', 'd.md', 'e.md'].map(getLoadedSha)).toEqual([
        'a2',
        undefined,
        undefined,
        'd1',
        'e1',
      ]);
    });

    test('should forget a committed file whose new SHA isn’t known', () => {
      setLoadedFiles([{ path: 'a.md', sha: 'a1' }]);

      updateStores({
        changes: [{ action: 'update', path: 'a.md', data: 'a' }],
        savedEntries: [],
        savedAssets: [],
      });

      expect(getLoadedSha('a.md')).toBeUndefined();
    });

    test('should update the entry template files', () => {
      const path = '.sveltia/templates/posts/rfc.json';

      updateStores({
        changes: [{ action: 'create', path, data: '{}' }],
        savedEntries: [],
        savedAssets: [],
        files: { [path]: { sha: 'abc' } },
      });
      expect(entryTemplateFiles.current).toMatchObject([{ path, sha: 'abc', text: '{}' }]);

      updateStores({ changes: [{ action: 'delete', path }], savedEntries: [], savedAssets: [] });
      expect(entryTemplateFiles.current).toEqual([]);
    });

    test('should update allEntries store by replacing saved entries', () => {
      /** @type {Entry[]} */
      const existingEntries = [
        // @ts-ignore - Minimal test objects
        { id: 'entry1', slug: 'post-1', subPath: 'post-1', locales: {} },
        // @ts-ignore - Minimal test objects
        { id: 'entry2', slug: 'post-2', subPath: 'post-2', locales: {} },
        // @ts-ignore - Minimal test objects
        { id: 'entry3', slug: 'post-3', subPath: 'post-3', locales: {} },
      ];

      /** @type {Entry[]} */
      const savedEntries = [
        // @ts-ignore - Minimal test objects
        { id: 'entry2', slug: 'updated-post-2', subPath: 'updated-post-2', locales: {} }, // Updated entry
        // @ts-ignore - Minimal test objects
        { id: 'entry4', slug: 'new-post-4', subPath: 'new-post-4', locales: {} }, // New entry
      ];

      /** @type {FileChange[]} */
      const changes = [];
      /** @type {Asset[]} */
      const savedAssets = [];

      allEntries.current = existingEntries;

      updateStores({ changes, savedEntries, savedAssets });

      // The function should filter out entries that match saved entry IDs, then add saved entries
      expect(allEntries.current).toEqual([
        // @ts-ignore - Minimal test objects
        { id: 'entry1', slug: 'post-1', subPath: 'post-1', locales: {} }, // Not in savedEntries, so kept
        // @ts-ignore - Minimal test objects
        { id: 'entry3', slug: 'post-3', subPath: 'post-3', locales: {} }, // Not in savedEntries, so kept
        // @ts-ignore - Minimal test objects
        { id: 'entry2', slug: 'updated-post-2', subPath: 'updated-post-2', locales: {} }, // Saved entry (replaces old entry2)
        // @ts-ignore - Minimal test objects
        { id: 'entry4', slug: 'new-post-4', subPath: 'new-post-4', locales: {} }, // New saved entry
      ]);
    });

    test('should replace the entries previously in the rewritten array files', () => {
      const data = { path: 'data/items.json' };
      const other = { path: 'data/other.json' };

      /** @type {any[]} */
      const existingEntries = [
        { id: 'a', arrayIndex: 0, locales: { en: data } },
        { id: 'b', arrayIndex: 1, locales: { en: data } },
        { id: 'c', slug: 'c', locales: { en: { path: 'posts/c.md' } } },
        { id: 'd', arrayIndex: 0, locales: { en: other } },
        // Not an array item, so kept even though the path is the same
        { id: 'e', slug: 'e', locales: { en: data } },
      ];

      /** @type {any[]} */
      const arrayFileEntries = [
        { id: 'a', arrayIndex: 1, locales: { en: data } },
        { id: 'n', arrayIndex: 0, locales: { en: data } },
      ];

      /** @type {any} */
      const savedC = { id: 'c', slug: 'c2', locales: { en: { path: 'posts/c.md' } } };

      allEntries.current = existingEntries;

      updateStores({
        changes: [],
        savedEntries: [arrayFileEntries[0], savedC],
        savedAssets: [],
        arrayFileEntries,
      });

      expect(allEntries.current).toEqual([
        existingEntries[3],
        existingEntries[4],
        savedC,
        arrayFileEntries[0],
        arrayFileEntries[1],
      ]);
      // The saved array entry is not added twice
      expect(allEntries.current.filter(({ id }) => id === 'a')).toHaveLength(1);
    });

    test('should update allAssets store by filtering out moved, deleted, and saved assets', () => {
      /** @type {Asset[]} */
      const existingAssets = [
        {
          path: 'images/photo1.jpg',
          name: 'photo1.jpg',
          sha: 'sha1',
          size: 100,
          kind: 'image',
          // @ts-ignore - Minimal test objects
          folder: {},
        },
        {
          path: 'images/photo2.jpg',
          name: 'photo2.jpg',
          sha: 'sha2',
          size: 200,
          kind: 'image',
          // @ts-ignore - Minimal test objects
          folder: {},
        },
        {
          path: 'images/photo3.jpg',
          name: 'photo3.jpg',
          sha: 'sha3',
          size: 300,
          kind: 'image',
          // @ts-ignore - Minimal test objects
          folder: {},
        },
        {
          path: 'images/old-photo.jpg',
          name: 'old-photo.jpg',
          sha: 'sha4',
          size: 400,
          kind: 'image',
          // @ts-ignore - Minimal test objects
          folder: {},
        },
        {
          path: 'images/to-delete.jpg',
          name: 'to-delete.jpg',
          sha: 'sha5',
          size: 500,
          kind: 'image',
          // @ts-ignore - Minimal test objects
          folder: {},
        },
      ];

      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('move'),
          path: 'images/new-photo.jpg',
          previousPath: 'images/old-photo.jpg',
        },
        { action: /** @type {CommitAction} */ ('delete'), path: 'images/to-delete.jpg' },
      ];

      /** @type {Asset[]} */
      const savedAssets = [
        {
          path: 'images/photo2.jpg',
          name: 'updated-photo2.jpg',
          sha: 'sha2',
          size: 200,
          kind: 'image',
          // @ts-ignore - Minimal test objects
          folder: {},
        }, // Updated asset
        {
          path: 'images/new-photo4.jpg',
          name: 'photo4.jpg',
          sha: 'sha6',
          size: 600,
          kind: 'image',
          // @ts-ignore - Minimal test objects
          folder: {},
        }, // New asset
      ];

      /** @type {Entry[]} */
      const savedEntries = [];

      allAssets.current = existingAssets;

      updateStores({ changes, savedEntries, savedAssets });

      // Should filter out:
      // - images/photo2.jpg (in savedAssets paths)
      // - images/old-photo.jpg (in movedAssetPaths)
      // - images/to-delete.jpg (in deletedAssetPaths)
      // - images/new-photo4.jpg (in savedAssets paths, but wasn't in existing anyway)
      expect(allAssets.current).toEqual([
        // @ts-ignore - Minimal test objects
        {
          path: 'images/photo1.jpg',
          name: 'photo1.jpg',
          sha: 'sha1',
          size: 100,
          kind: 'image',
          folder: {},
        },
        // @ts-ignore - Minimal test objects
        {
          path: 'images/photo3.jpg',
          name: 'photo3.jpg',
          sha: 'sha3',
          size: 300,
          kind: 'image',
          folder: {},
        },
        // Saved assets are added at the end
        // @ts-ignore - Minimal test objects
        {
          path: 'images/photo2.jpg',
          name: 'updated-photo2.jpg',
          sha: 'sha2',
          size: 200,
          kind: 'image',
          folder: {},
        },
        // @ts-ignore - Minimal test objects
        {
          path: 'images/new-photo4.jpg',
          name: 'photo4.jpg',
          sha: 'sha6',
          size: 600,
          kind: 'image',
          folder: {},
        },
      ]);
    });

    test('should handle empty arrays', () => {
      /** @type {Entry[]} */
      const existingEntries = [
        // @ts-ignore - Minimal test objects
        { id: 'entry1', slug: 'post-1', subPath: 'post-1', locales: {} },
      ];

      /** @type {Asset[]} */
      const existingAssets = [
        {
          path: 'images/photo1.jpg',
          name: 'photo1.jpg',
          sha: 'sha1',
          size: 100,
          kind: 'image',
          // @ts-ignore - Minimal test objects
          folder: {},
        },
      ];

      allEntries.current = existingEntries;
      allAssets.current = existingAssets;

      updateStores({
        changes: [],
        savedEntries: [],
        savedAssets: [],
      });

      expect(allEntries.current).toEqual(existingEntries); // No changes because no saved entries
      // No changes because no saved assets or changes
      expect(allAssets.current).toEqual(existingAssets);
    });
  });

  describe('saveChanges', () => {
    /** @type {FileChange[]} */
    const simpleChanges = [
      {
        action: /** @type {CommitAction} */ ('create'),
        path: 'posts/a.md',
        slug: 'a',
        data: '# A',
      },
    ];

    /** @type {CommitOptions} */
    const simpleOptions = { commitType: /** @type {CommitType} */ ('create') };

    test('updates the pull request of the change set after a commit', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
      vi.mocked(syncChangeSetRequest).mockRejectedValueOnce(new Error('No pull request'));
      await saveChanges({ changes: simpleChanges, options: simpleOptions });
      await vi.waitFor(() => expect(error).toHaveBeenCalled());

      expect(syncChangeSetRequest).toHaveBeenCalledWith(
        expect.objectContaining({ sha: 'commit123' }),
        { previousHead: expect.any(String) },
      );
      changeSet.current = undefined;
      error.mockRestore();
    });

    test('records whether the commit is expected to start a deployment', async () => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name: 'github', skip_ci: true } });
      lastCommitPublishHint.current = { published: true, time: 0 };

      // The site is rebuilt from the commit, which skips CI as configured, so the Publish Changes
      // button has to offer a deployment again, whatever the previous commit did
      await saveChanges({ changes: simpleChanges, options: { commitType: 'uploadMedia' } });
      expect(productionSHA.current).toBe('commit123');
      expect(lastCommitPublishHint.current.published).toBe(false);
      // The toolbar follows the build only of a commit expected to start one
      expect(siteBuildTracked.current).toBe(false);

      // A deletion is always deployed, so the content doesn’t stay online
      await saveChanges({ changes: simpleChanges, options: { commitType: 'delete' } });
      expect(lastCommitPublishHint.current.published).toBe(true);
      expect(siteBuildTracked.current).toBe(true);

      await saveChanges({
        changes: simpleChanges,
        options: { commitType: 'update', skipCI: true },
      });
      expect(lastCommitPublishHint.current.published).toBe(false);

      await saveChanges({
        changes: simpleChanges,
        options: { commitType: 'update', skipCI: false },
      });
      expect(lastCommitPublishHint.current.published).toBe(true);
    });

    test('should move and delete the asset metadata files along with the assets', async () => {
      /**
       * Create an asset metadata file list item.
       * @param {string} assetPath Asset path.
       * @param {string} credit Credit.
       * @returns {any} File.
       */
      const createMetadataFile = (assetPath, credit) => ({
        path: `.sveltia/media/${assetPath}.json`,
        name: `${assetPath}.json`,
        sha: `sha-${assetPath}`,
        size: 0,
        text: JSON.stringify({ credit }),
        type: 'assetMetadata',
      });

      assetMetadataFiles.current = [createMetadataFile('a.jpg', 'A')];

      // The file someone else has added in the meantime is found as well
      vi.mocked(checkForRemoteChanges).mockImplementationOnce(async () => {
        assetMetadataFiles.current = [
          ...assetMetadataFiles.current,
          createMetadataFile('b.jpg', 'B'),
        ];
      });

      mockCommitChanges.mockResolvedValue({
        sha: 'commit123',
        date: new Date(),
        files: { 'c.jpg': { sha: 'sha-c' }, '.sveltia/media/c.jpg.json': { sha: 'sha-b' } },
      });

      await saveChanges({
        changes: [
          { action: 'delete', path: 'a.jpg', previousSha: 'sha-a' },
          { action: 'move', path: 'c.jpg', previousPath: 'b.jpg', data: 'x' },
        ],
        options: { commitType: 'deleteMedia' },
      });

      expect(mockCommitChanges.mock.calls[0][0]).toEqual([
        { action: 'delete', path: 'a.jpg', previousSha: 'sha-a' },
        { action: 'move', path: 'c.jpg', previousPath: 'b.jpg', data: 'x' },
        { action: 'delete', path: '.sveltia/media/a.jpg.json', previousSha: 'sha-a.jpg' },
        {
          action: 'move',
          path: '.sveltia/media/c.jpg.json',
          previousPath: '.sveltia/media/b.jpg.json',
          previousSha: 'sha-b.jpg',
          data: '{"credit":"B"}',
        },
      ]);
      // The commit message is made from the changes the user has made
      expect(vi.mocked(promptCommitMessage).mock.calls[0][0]).toHaveLength(2);
      expect(getAssetMetadata({ path: 'a.jpg' })).toBe(undefined);
      expect(getAssetMetadata({ path: 'c.jpg' })).toEqual({ credit: 'B' });
      expect(assetMetadataFiles.current.map(({ sha }) => sha)).toEqual(['sha-b']);

      assetMetadataFiles.current = [];
    });

    test('should check the repository for changes before committing', async () => {
      /** @type {string[]} */
      const order = [];

      vi.mocked(checkForRemoteChanges).mockImplementation(async () => {
        order.push('check');

        return undefined;
      });

      mockCommitChanges.mockImplementation(async () => {
        order.push('commit');

        return { sha: 'commit123', date: new Date(), files: {} };
      });

      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(order).toEqual(['check', 'commit']);
    });

    test('should ask for a commit message before checking, and commit with the answer', async () => {
      /** @type {string[]} */
      const order = [];

      vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => {
        order.push('prompt');

        return { ...options, userMessage: 'JIRA-1' };
      });

      vi.mocked(checkForRemoteChanges).mockImplementation(async () => {
        order.push('check');

        return undefined;
      });

      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(order).toEqual(['prompt', 'check']);
      expect(promptCommitMessage).toHaveBeenCalledWith(simpleChanges, simpleOptions);
      expect(mockCommitChanges).toHaveBeenCalledWith(simpleChanges, {
        ...simpleOptions,
        userMessage: 'JIRA-1',
      });
    });

    test('should neither check nor commit when the user cancels the commit', async () => {
      const error = new Error('commit_cancelled');

      vi.mocked(promptCommitMessage).mockRejectedValue(error);

      await expect(saveChanges({ changes: simpleChanges, options: simpleOptions })).rejects.toBe(
        error,
      );
      expect(checkForRemoteChanges).not.toHaveBeenCalled();
      expect(mockCommitChanges).not.toHaveBeenCalled();
    });

    test('should commit anyway when the check fails, reporting the failure', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const error = new Error('offline');

      vi.mocked(checkForRemoteChanges).mockRejectedValue(error);

      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(mockCommitChanges).toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith('Failed to check the repository for changes.', error);
      consoleSpy.mockRestore();
    });

    test('should hold off further checks while the commit is being made', async () => {
      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(suspendChecksWhile).toHaveBeenCalledTimes(1);

      // The commit was made inside the suspended section
      const [task] = vi.mocked(suspendChecksWhile).mock.calls[0];

      expect(task).toBeInstanceOf(Function);
      expect(mockCommitChanges).toHaveBeenCalledTimes(1);
    });

    test('should combine the changes to a file storing all the entries while checks are held off', async () => {
      /** @type {boolean[]} */
      const suspended = [];
      let inside = false;

      vi.mocked(suspendChecksWhile).mockImplementation(async (task) => {
        inside = true;

        try {
          return await task();
        } finally {
          inside = false;
        }
      });
      vi.mocked(combineArrayFileChanges).mockImplementation(async (changes) => {
        suspended.push(inside);

        return { changes, arrayFileUpdates: [] };
      });

      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      // A check for remote changes would otherwise replace the items the changes are applied to
      expect(suspended).toEqual([true]);
    });

    test('should record the commit as the head the stores reflect on a Git backend', async () => {
      /** @type {any} */ (backend).current = {
        commitChanges: mockCommitChanges,
        fetchLastCommit: vi.fn(),
        repository: { databaseName: 'test-db' },
      };

      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(repositoryHead.current).toBe('commit123');
    });

    test('should record the commit as the head when it is made on top of the head', async () => {
      /** @type {any} */ (backend).current = {
        commitChanges: mockCommitChanges,
        fetchLastCommit: vi.fn(),
        repository: { databaseName: 'test-db' },
      };
      repositoryHead.current = 'head0';
      mockCommitChanges.mockResolvedValue({
        sha: 'commit123',
        date: new Date(),
        parentSha: 'head0',
        files: {},
      });

      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(repositoryHead.current).toBe('commit123');
      // Only the check before committing
      expect(checkForRemoteChanges).toHaveBeenCalledTimes(1);
    });

    test('should keep the head and check again when the commit lands on someone else’s', async () => {
      /** @type {any} */ (backend).current = {
        commitChanges: mockCommitChanges,
        fetchLastCommit: vi.fn(),
        repository: { databaseName: 'test-db' },
      };
      repositoryHead.current = 'head0';
      // A colleague’s commit to another file was made after the check before committing
      mockCommitChanges.mockResolvedValue({
        sha: 'commit123',
        date: new Date(),
        parentSha: 'colleague1',
        files: {},
      });

      const { commit } = await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(commit.sha).toBe('commit123');
      // The colleague’s commit is still to be fetched, so the stores don’t reflect the new head
      expect(repositoryHead.current).toBe('head0');
      // Once before committing, once after to fetch the colleague’s commit
      expect(checkForRemoteChanges).toHaveBeenCalledTimes(2);
    });

    test('tells a change set that a commit landed on someone else’s', async () => {
      /** @type {any} */ (backend).current = {
        commitChanges: mockCommitChanges,
        fetchLastCommit: vi.fn(),
        repository: { databaseName: 'test-db' },
      };
      repositoryHead.current = 'head0';
      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
      mockCommitChanges.mockResolvedValue({
        sha: 'commit123',
        date: new Date(),
        parentSha: 'colleague1',
        files: {},
      });

      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(syncChangeSetRequest).toHaveBeenCalledWith(expect.anything(), {
        previousHead: undefined,
      });
      changeSet.current = undefined;
    });

    test('should report a failed check after a commit landing on someone else’s', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const error = new Error('offline');

      /** @type {any} */ (backend).current = {
        commitChanges: mockCommitChanges,
        fetchLastCommit: vi.fn(),
        repository: { databaseName: 'test-db' },
      };
      repositoryHead.current = 'head0';
      mockCommitChanges.mockResolvedValue({
        sha: 'commit123',
        date: new Date(),
        parentSha: 'colleague1',
        files: {},
      });
      vi.mocked(checkForRemoteChanges)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(error);

      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      await vi.waitFor(() => {
        expect(consoleSpy).toHaveBeenCalledWith(
          'Failed to check the repository for changes.',
          error,
        );
      });
      expect(repositoryHead.current).toBe('head0');
      consoleSpy.mockRestore();
    });

    test('should leave the head alone on a backend without commits to compare', async () => {
      await saveChanges({ changes: simpleChanges, options: simpleOptions });

      expect(repositoryHead.current).toBe('');
    });

    test('should commit changes and return results', async () => {
      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'posts/new-post.md',
          slug: 'new-post',
          data: '# New Post\nContent here',
        },
      ];

      /** @type {Entry[]} */
      const savingEntries = [
        // @ts-ignore - Minimal test object
        {
          id: 'entry1',
          slug: 'new-post',
          subPath: 'new-post',
          locales: {},
        },
      ];

      /** @type {CommitOptions} */
      const options = {
        commitType: /** @type {CommitType} */ ('create'),
      };

      // @ts-ignore - Type issues in test
      const result = await saveChanges({
        changes,
        savingEntries,
        savingAssets: [],
        options,
      });

      expect(mockCommitChanges).toHaveBeenCalledWith(changes, options);
      expect(result).toHaveProperty('commit');
      expect(result).toHaveProperty('savedEntries');
      expect(result).toHaveProperty('savedAssets');
      expect(result.savedEntries).toHaveLength(1);
    });

    test('should commit the combined changes and use the entries made from the array files', async () => {
      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('update'),
          path: 'data/items.json',
          data: '{}',
          arrayItem: { index: 0 },
        },
      ];

      /** @type {FileChange[]} */
      const combinedChanges = [
        { action: /** @type {CommitAction} */ ('update'), path: 'data/items.json', data: '[]' },
      ];

      /** @type {any[]} */
      const arrayFileUpdates = [{ path: 'data/items.json' }];
      /** @type {any} */
      const arrayEntry = { id: 'a', slug: 'a', locales: { en: { path: 'data/items.json' } } };
      /** @type {any} */
      const otherEntry = { id: 'b', slug: 'b', locales: { en: { path: 'posts/b.md' } } };
      /** @type {any} */
      const savedArrayEntry = { ...arrayEntry, arrayIndex: 0 };

      /** @type {any} */
      const newArrayEntry = {
        id: 'n',
        arrayIndex: 1,
        locales: { en: { path: 'data/items.json' } },
      };

      vi.mocked(combineArrayFileChanges).mockResolvedValue({
        changes: combinedChanges,
        // @ts-ignore - Minimal test objects
        arrayFileUpdates,
      });
      vi.mocked(createArrayFileEntries).mockReturnValue({
        entries: [savedArrayEntry, newArrayEntry],
        savedEntries: new Map([[arrayEntry, savedArrayEntry]]),
      });

      const commitDate = new Date('2023-01-01T12:00:00Z');

      mockCommitChanges.mockResolvedValue({ sha: 'commit123', date: commitDate, files: {} });
      allEntries.current = [];

      /** @type {CommitOptions} */
      const options = { commitType: /** @type {CommitType} */ ('update') };

      const result = await saveChanges({
        changes,
        savingEntries: [arrayEntry, otherEntry],
        options,
      });

      expect(combineArrayFileChanges).toHaveBeenCalledWith(changes);
      expect(mockCommitChanges).toHaveBeenCalledWith(combinedChanges, options);
      expect(createArrayFileEntries).toHaveBeenCalledWith({
        arrayFileUpdates,
        savingEntries: [arrayEntry, otherEntry],
        meta: { commitAuthor: expect.any(Object), commitDate },
      });
      expect(result.savedEntries).toEqual([
        savedArrayEntry,
        { ...otherEntry, commitAuthor: expect.any(Object), commitDate },
      ]);
      expect(result.savedEntries[0]).toBe(savedArrayEntry);
      expect(allEntries.current).toEqual([
        { ...otherEntry, commitAuthor: expect.any(Object), commitDate },
        savedArrayEntry,
        newArrayEntry,
      ]);
    });

    test('should handle asset changes', async () => {
      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'images/photo.jpg',
          data: new File(['fake image data'], 'photo.jpg'),
        },
      ];

      /** @type {Asset[]} */
      const savingAssets = [
        // @ts-ignore - Minimal test object
        {
          path: 'images/photo.jpg',
          name: 'photo.jpg',
          size: 1024,
          sha: 'test-sha',
          kind: /** @type {AssetKind} */ ('image'),
          folder: /** @type {AssetFolderInfo} */ (
            createMockAssetFolder({ internalPath: 'images', publicPath: '/images' })
          ),
        },
      ];

      mockCommitChanges.mockResolvedValue({
        sha: 'commit456',
        date: new Date('2023-01-01T12:00:00Z'),
        files: {
          'images/photo.jpg': {
            sha: 'file123',
            file: new File(['fake image data'], 'photo.jpg'),
          },
        },
      });

      /** @type {CommitOptions} */
      const options = {
        commitType: /** @type {CommitType} */ ('create'),
      };

      const { cacheAssetBlob } = await import('$lib/services/assets/info');
      const createObjectURL = vi.spyOn(URL, 'createObjectURL');

      // @ts-ignore - Type issues in test
      const result = await saveChanges({
        changes,
        savingEntries: [],
        // A moved asset comes with the URL of its previous file, which is replaced
        savingAssets: savingAssets.map((asset) => ({ ...asset, blobURL: 'blob:old' })),
        options,
      });

      expect(result.savedAssets).toHaveLength(1);
      expect(result.savedAssets[0]).toMatchObject({
        path: 'images/photo.jpg',
        name: 'photo.jpg',
        sha: 'file123',
        blobURL: 'blob:http://localhost/display-url',
      });
      // The URL is made for display, so a file like an SVG image can’t run script on the CMS
      // origin, and the saved file is remembered for the asset
      expect(cacheAssetBlob).toHaveBeenCalledExactlyOnceWith(
        result.savedAssets[0],
        expect.any(File),
      );
      expect(createObjectURL).not.toHaveBeenCalled();
    });

    test('should hand a saved SVG image to the display URL helper as it is', async () => {
      const { cacheAssetBlob } = await import('$lib/services/assets/info');
      const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
      const file = new File([svg], 'diagram.svg', { type: 'image/svg+xml' });

      mockCommitChanges.mockResolvedValue({
        sha: 'commit456',
        date: new Date('2023-01-01T12:00:00Z'),
        files: { 'images/diagram.svg': { sha: 'file123', file } },
      });

      const result = await saveChanges({
        changes: [{ action: 'create', path: 'images/diagram.svg', data: file }],
        // @ts-ignore - Minimal test object
        savingAssets: [{ path: 'images/diagram.svg', name: 'diagram.svg' }],
        options: { commitType: 'create' },
      });

      // The helper gives the asset the URL of a wrapper that can’t run script, and remembers the
      // file itself, so reading the asset gives the file rather than the wrapper
      expect(cacheAssetBlob).toHaveBeenCalledExactlyOnceWith(result.savedAssets[0], file);
    });

    test('should give a saved local file its modification date', async () => {
      const file = new File(['data'], 'photo.jpg', { lastModified: 1700000000000 });

      mockCommitChanges.mockResolvedValue({
        sha: 'commit456',
        files: { 'images/photo.jpg': { sha: 'file123', file } },
      });

      const result = await saveChanges({
        changes: [{ action: 'create', path: 'images/photo.jpg', data: file }],
        // @ts-ignore - Minimal test object
        savingAssets: [{ path: 'images/photo.jpg', name: 'photo.jpg' }],
        options: { commitType: 'create' },
      });

      expect(result.savedAssets[0].lastModified).toEqual(new Date(1700000000000));
    });

    test('should not give a saved asset a modification date without a local file', async () => {
      mockCommitChanges.mockResolvedValue({
        sha: 'commit456',
        date: new Date('2023-01-01T12:00:00Z'),
        files: { 'images/photo.jpg': { sha: 'file123' } },
      });

      const result = await saveChanges({
        changes: [
          { action: 'create', path: 'images/photo.jpg', data: new File([''], 'photo.jpg') },
        ],
        // @ts-ignore - Minimal test object
        savingAssets: [{ path: 'images/photo.jpg', name: 'photo.jpg' }],
        options: { commitType: 'create' },
      });

      expect(result.savedAssets[0]).not.toHaveProperty('lastModified');
    });

    test('should complete the save when the saved asset can’t be cached', async () => {
      const { cacheAssetBlob } = await import('$lib/services/assets/info');
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const error = new Error('cache failed');
      const file = new File(['fake image data'], 'photo.jpg');

      vi.mocked(cacheAssetBlob).mockRejectedValueOnce(error);
      allAssets.current = [];
      mockCommitChanges.mockResolvedValue({
        sha: 'commit456',
        date: new Date('2023-01-01T12:00:00Z'),
        files: { 'images/photo.jpg': { sha: 'file123', file } },
      });

      const result = await saveChanges({
        changes: [{ action: 'create', path: 'images/photo.jpg', data: file }],
        // @ts-ignore - Minimal test object
        savingAssets: [{ path: 'images/photo.jpg', name: 'photo.jpg' }],
        options: { commitType: 'create' },
      });

      expect(result.savedAssets[0]).toMatchObject({ path: 'images/photo.jpg', sha: 'file123' });
      expect(allAssets.current).toEqual(result.savedAssets);
      expect(consoleSpy).toHaveBeenCalledWith('Failed to cache the saved asset.', error);
      consoleSpy.mockRestore();
    });

    test('should complete the save when the file cache can’t be written', async () => {
      const { IndexedDB } = await import('@sveltia/utils/storage');
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const error = new DOMException('Quota exceeded', 'QuotaExceededError');

      /**
       * Mock IndexedDB constructor whose writes fail.
       * @returns {object} Mock cache database instance.
       */
      function MockIndexedDB() {
        return { delete: vi.fn(), set: vi.fn().mockRejectedValue(error) };
      }

      vi.mocked(IndexedDB).mockImplementationOnce(/** @type {any} */ (MockIndexedDB));

      /** @type {any} */ (backend).current = {
        commitChanges: mockCommitChanges,
        fetchLastCommit: vi.fn(),
        repository: { databaseName: 'quota-db' },
      };
      repositoryHead.current = 'commit000';
      allEntries.current = [];
      mockCommitChanges.mockResolvedValue({
        sha: 'commit123',
        parentSha: 'commit000',
        date: new Date('2023-01-01T12:00:00Z'),
        files: {},
      });

      /** @type {any} */
      const entry = { id: 'entry-a', slug: 'a', locales: {} };

      const result = await saveChanges({
        changes: simpleChanges,
        savingEntries: [entry],
        options: simpleOptions,
      });

      // The commit has landed, so the stores reflect it and the head moves on
      expect(result.commit.sha).toBe('commit123');
      expect(allEntries.current).toEqual([expect.objectContaining({ id: 'entry-a' })]);
      expect(repositoryHead.current).toBe('commit123');
      expect(consoleSpy).toHaveBeenCalledWith('Failed to update the file cache.', error);
      consoleSpy.mockRestore();
    });

    test('should handle asset changes with missing file in commit results', async () => {
      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'images/photo2.jpg',
          data: new File(['fake image data'], 'photo2.jpg'),
        },
      ];

      /** @type {Asset[]} */
      const savingAssets = [
        // @ts-ignore - Minimal test object
        {
          path: 'images/photo2.jpg',
          name: 'photo2.jpg',
          size: 2048,
          sha: 'test-sha-2',
          kind: /** @type {AssetKind} */ ('image'),
          folder: /** @type {AssetFolderInfo} */ (
            createMockAssetFolder({ internalPath: 'images', publicPath: '/images' })
          ),
        },
      ];

      mockCommitChanges.mockResolvedValue({
        sha: 'commit789',
        date: new Date('2023-01-01T12:00:00Z'),
        files: {
          // No entry for 'images/photo2.jpg' - file is undefined
        },
      });

      /** @type {CommitOptions} */
      const options = {
        commitType: /** @type {CommitType} */ ('create'),
      };

      // @ts-ignore - Type issues in test
      const result = await saveChanges({
        changes,
        savingEntries: [],
        savingAssets,
        options,
      });

      expect(result.savedAssets).toHaveLength(1);
      expect(result.savedAssets[0]).toMatchObject({
        path: 'images/photo2.jpg',
        name: 'photo2.jpg',
        sha: undefined,
        blobURL: undefined,
      });
    });

    test('should handle asset changes with sha but no file in commit results', async () => {
      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'images/photo3.jpg',
          data: new File(['fake image data'], 'photo3.jpg'),
        },
      ];

      /** @type {Asset[]} */
      const savingAssets = [
        // @ts-ignore - Minimal test object
        {
          path: 'images/photo3.jpg',
          name: 'photo3.jpg',
          size: 3072,
          sha: 'test-sha-3',
          kind: /** @type {AssetKind} */ ('image'),
          folder: /** @type {AssetFolderInfo} */ (
            createMockAssetFolder({ internalPath: 'images', publicPath: '/images' })
          ),
        },
      ];

      mockCommitChanges.mockResolvedValue({
        sha: 'commit999',
        date: new Date('2023-01-01T12:00:00Z'),
        files: {
          'images/photo3.jpg': {
            sha: 'new-file-sha',
            // file property is missing/undefined
          },
        },
      });

      /** @type {CommitOptions} */
      const options = {
        commitType: /** @type {CommitType} */ ('create'),
      };

      // @ts-ignore - Type issues in test
      const result = await saveChanges({
        changes,
        savingEntries: [],
        savingAssets,
        options,
      });

      expect(result.savedAssets).toHaveLength(1);
      expect(result.savedAssets[0]).toMatchObject({
        path: 'images/photo3.jpg',
        name: 'photo3.jpg',
        sha: 'new-file-sha',
        blobURL: undefined,
      });
      expect(URL.createObjectURL).not.toHaveBeenCalled();
    });

    test('should handle missing user information', async () => {
      // An account without any identity, as with the local backend
      mockUserState.account = { backendName: 'local' };

      /** @type {any} */ (backend).current = {
        commitChanges: mockCommitChanges,
        repository: { databaseName: 'test-db' },
      };

      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'posts/test.md',
          slug: 'test',
          data: '# Test',
        },
      ];

      /** @type {Entry[]} */
      const savingEntries = [
        // @ts-ignore - Minimal test object
        {
          id: 'entry1',
          slug: 'test',
          subPath: 'test',
          locales: {},
        },
      ];

      /** @type {CommitOptions} */
      const options = {
        commitType: /** @type {CommitType} */ ('create'),
      };

      // @ts-ignore - Type issues in test
      const result = await saveChanges({
        changes,
        savingEntries,
        savingAssets: [],
        options,
      });

      expect(result.savedEntries[0].commitAuthor).toBeUndefined();
    });

    test('should update stores', async () => {
      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'posts/new.md',
          slug: 'new',
          data: '# New',
        },
      ];

      /** @type {CommitOptions} */
      const options = {
        commitType: /** @type {CommitType} */ ('create'),
      };

      const entries = allEntries.current;
      const assets = allAssets.current;

      // @ts-ignore - Type issues in test
      await saveChanges({
        changes,
        savingEntries: [],
        savingAssets: [],
        options,
      });

      // The state is replaced with new arrays
      expect(allEntries.current).not.toBe(entries);
      expect(allAssets.current).not.toBe(assets);
    });

    test('should log debug information when devMode is enabled', async () => {
      // Mock console.debug to track debug calls
      const consoleSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

      mockPrefs.devModeEnabled = true;

      /** @type {FileChange[]} */
      const changes = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'posts/debug-test.md',
          slug: 'debug-test',
          data: '# Debug Test',
        },
      ];

      /** @type {CommitOptions} */
      const options = {
        commitType: /** @type {CommitType} */ ('create'),
      };

      // @ts-ignore - Type issues in test
      await saveChanges({
        changes,
        savingEntries: [],
        savingAssets: [],
        options,
      });

      // Verify that console.debug was called twice (for changes and commit results)
      expect(consoleSpy).toHaveBeenCalledTimes(2);
      expect(consoleSpy).toHaveBeenCalledWith('Commit changes:', changes);
      expect(consoleSpy).toHaveBeenCalledWith(
        'Commit results:',
        expect.objectContaining({
          author: expect.any(Object),
          sha: 'commit123',
          date: expect.any(Date),
        }),
      );

      // Clean up
      consoleSpy.mockRestore();
    });
  });
});
