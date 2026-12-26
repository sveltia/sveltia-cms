// @ts-nocheck
// @vitest-environment happy-dom

import { IndexedDB } from '@sveltia/utils/storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@sveltia/utils/storage');
vi.mock('$lib/services/user/account.svelte', () => ({
  user: { account: { backendName: 'local' } },
}));
// Covered on its own
vi.mock('$lib/services/user/adopt-legacy', () => ({ adoptLegacyRecords: vi.fn(async () => {}) }));
vi.mock('$lib/services/backends', () => ({
  // Simulate the backend being initialized
  backend: { current: { repository: { databaseName: 'test-db' } } },
}));

describe('draft/backup/storage', () => {
  /** @type {any} */
  const mockBackupDB = {
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    values: vi.fn(),
  };

  let deleteBackup;
  let getBackup;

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

    ({ deleteBackup, getBackup } = await import('./storage'));

    // Wait for the effect that initializes the database
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
  });

  describe('deleteBackup', () => {
    it('should delete backup for existing entry', async () => {
      await deleteBackup('posts', 'my-post');

      expect(mockBackupDB.delete).toHaveBeenCalledWith(['posts', 'my-post']);
    });

    it('should delete backup for new entry', async () => {
      await deleteBackup('posts', '?_draft=abc');

      expect(mockBackupDB.delete).toHaveBeenCalledWith(['posts', '?_draft=abc']);
    });

    it('should handle null database', async () => {
      vi.mocked(IndexedDB).mockReturnValue(null);

      await expect(deleteBackup('posts', 'my-post')).resolves.not.toThrow();
    });
  });

  describe('getBackups()', () => {
    it('gives the backups, each new entry’s under a key of its own', async () => {
      const { getBackups } = await import('./storage');
      const timestamp = new Date(1_700_000_000_000);
      const existing = { collectionName: 'posts', slug: 'hello', timestamp };
      const legacy = { collectionName: 'posts', slug: '', timestamp };
      const migrated = { ...legacy, slug: '?_draft=1700000000000' };

      mockBackupDB.values.mockResolvedValue([existing, legacy]);

      expect(await getBackups()).toEqual([existing, migrated]);
      expect(mockBackupDB.put).toHaveBeenCalledExactlyOnceWith(migrated);
      expect(mockBackupDB.delete).toHaveBeenCalledExactlyOnceWith(['posts', '']);
    });

    it('still gives the others if a backup can’t be given a new key', async () => {
      const { getBackups } = await import('./storage');
      const timestamp = new Date();
      const existing = { collectionName: 'posts', slug: 'hello', timestamp };

      mockBackupDB.values.mockResolvedValue([
        { collectionName: 'posts', slug: '', timestamp },
        existing,
      ]);
      mockBackupDB.put.mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));

      expect(await getBackups()).toEqual([existing]);
      // The backup is still there
      expect(mockBackupDB.delete).not.toHaveBeenCalled();
    });
  });

  describe('moveBackupsToDefaultBranch()', () => {
    it('moves the backups made on the default branch as another one', async () => {
      const { moveBackupsToDefaultBranch } = await import('./storage');
      const moving = { collectionName: 'posts', slug: 'hello?_branch=main' };
      const taken = { collectionName: 'posts', slug: 'taken?_branch=main' };
      const other = { collectionName: 'posts', slug: 'hello?_branch=staging' };

      mockBackupDB.values.mockResolvedValue([moving, taken, other]);
      mockBackupDB.get.mockImplementation(async ([, slug]) =>
        slug === 'taken' ? { collectionName: 'posts', slug } : undefined,
      );
      await moveBackupsToDefaultBranch('main');

      expect(mockBackupDB.put).toHaveBeenCalledExactlyOnceWith({ ...moving, slug: 'hello' });
      expect(mockBackupDB.delete).toHaveBeenCalledExactlyOnceWith(['posts', moving.slug]);

      mockBackupDB.values.mockResolvedValue(undefined);
      await moveBackupsToDefaultBranch('main');
      expect(mockBackupDB.put).toHaveBeenCalledOnce();
    });
  });

  describe('backupRevision', () => {
    it('goes up when a backup is stored or deleted', async () => {
      const { backupRevision, putBackup } = await import('./storage');
      const { current } = backupRevision;

      await deleteBackup('posts', 'hello');
      expect(backupRevision.current).toBe(current + 1);

      await putBackup({ collectionName: 'posts', slug: 'hello' });
      expect(backupRevision.current).toBe(current + 2);
    });
  });

  describe('getBackup', () => {
    it('should return backup with matching site config version', async () => {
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

      const result = await getBackup('posts', 'my-post');

      expect(mockBackupDB.get).toHaveBeenCalledWith(['posts', 'my-post']);
      expect(result).toEqual(backup);
    });

    it('should return null if backup does not exist', async () => {
      mockBackupDB.get.mockResolvedValue(undefined);

      const result = await getBackup('posts', 'my-post');

      expect(result).toBeNull();
    });

    it('should return the backup, whatever version of the CMS configuration it was made with', async () => {
      const backup = { collectionName: 'posts', slug: 'my-post', cmsConfigVersion: 'v1.0.0' };

      mockBackupDB.get.mockResolvedValue(backup);

      expect(await getBackup('posts', 'my-post')).toEqual(backup);
      expect(mockBackupDB.delete).not.toHaveBeenCalled();
    });
  });

  describe('backend effect', () => {
    it('should not use a database when the backend has no repository', async () => {
      // Re-import to get a fresh backend effect
      vi.resetModules();

      // Mock backend without repository
      vi.doMock('$lib/services/backends', () => ({
        backend: { current: { repository: undefined } },
      }));

      const { deleteBackup: _deleteBackup, getBackups } = await import('./storage');

      // Wait for the effect that initializes the database
      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      await _deleteBackup('posts', 'my-post');

      expect(mockBackupDB.delete).not.toHaveBeenCalled();
      expect(await getBackups()).toEqual([]);
    });

    it('should not use a database when the repository has no database name', async () => {
      vi.resetModules();

      vi.doMock('$lib/services/backends', () => ({
        backend: { current: { repository: { databaseName: undefined } } },
      }));

      const { deleteBackup: _deleteBackup } = await import('./storage');

      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      await _deleteBackup('posts', 'my-post');

      expect(mockBackupDB.delete).not.toHaveBeenCalled();
    });
    it('should use a database of its own for the test backend, which has no repository', async () => {
      vi.resetModules();

      vi.doMock('$lib/services/backends', () => ({
        backend: { current: { name: 'test-repo' } },
      }));

      const { IndexedDB: _IndexedDB } = await import('@sveltia/utils/storage');

      vi.mocked(_IndexedDB).mockImplementation(MockIndexedDB);

      const { deleteBackup: _deleteBackup } = await import('./storage');

      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      expect(_IndexedDB).toHaveBeenCalledExactlyOnceWith(
        'test-repo:sveltia-cms-test',
        'draft-backups:local',
        { keyPath: ['collectionName', 'slug'] },
      );

      await _deleteBackup('posts', 'my-post');

      expect(mockBackupDB.delete).toHaveBeenCalledWith(['posts', 'my-post']);
    });
  });

  describe('backend switch', () => {
    it('should open the database of the new backend when the backend changes', async () => {
      vi.resetModules();

      // Create the box with the fresh module graph, so the effect of the fresh module tracks it
      vi.doMock('$lib/services/backends', async () => ({
        backend: (await import('$lib/services/utils/state.svelte')).createRawState({
          repository: { databaseName: 'github:a/b' },
        }),
      }));

      const { backend: _backend } = await import('$lib/services/backends');
      const { IndexedDB: _IndexedDB } = await import('@sveltia/utils/storage');

      vi.mocked(_IndexedDB).mockImplementation(MockIndexedDB);

      const { deleteBackup: _deleteBackup } = await import('./storage');

      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      expect(_IndexedDB).toHaveBeenCalledTimes(1);
      expect(_IndexedDB).toHaveBeenLastCalledWith('github:a/b', 'draft-backups:local', {
        keyPath: ['collectionName', 'slug'],
      });

      _backend.current = { repository: { databaseName: 'local:a/b' } };

      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      expect(_IndexedDB).toHaveBeenCalledTimes(2);
      expect(_IndexedDB).toHaveBeenLastCalledWith('local:a/b', 'draft-backups:local', {
        keyPath: ['collectionName', 'slug'],
      });

      await _deleteBackup('posts', 'my-post');

      expect(mockBackupDB.delete).toHaveBeenCalledWith(['posts', 'my-post']);

      // Another backend object with the same database reuses the open handle
      _backend.current = { repository: { databaseName: 'local:a/b' } };

      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      expect(_IndexedDB).toHaveBeenCalledTimes(2);

      // Signing out closes it
      _backend.current = undefined;

      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      await _deleteBackup('posts', 'my-post');

      expect(mockBackupDB.delete).toHaveBeenCalledTimes(1);
    });
  });

  describe('additional backup tests', () => {
    it('should successfully get a null backup when none exists', async () => {
      mockBackupDB.get.mockResolvedValue(null);

      const result = await getBackup('posts', 'my-post');

      expect(result).toBeNull();
    });
  });

  describe('getBackup with null backupDB', () => {
    it('should handle null database gracefully', async () => {
      vi.mocked(IndexedDB).mockReturnValue(null);

      const result = await getBackup('posts', 'my-post');

      expect(result).toBeNull();
    });
  });

  describe('backend effect without a backend', () => {
    it('should not use a database when there is no backend', async () => {
      vi.resetModules();

      vi.doMock('$lib/services/backends', () => ({
        backend: { current: null },
      }));

      const { deleteBackup: _deleteBackup } = await import('./storage');

      await new Promise((resolve) => {
        setTimeout(resolve);
      });

      await _deleteBackup('posts', 'my-post');

      expect(mockBackupDB.delete).not.toHaveBeenCalled();
    });
  });
});
