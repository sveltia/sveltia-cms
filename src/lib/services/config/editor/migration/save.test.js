import { beforeEach, describe, expect, test, vi } from 'vitest';

import { ConfigFileConflictError } from '$lib/services/config/editor/save';

import { ContentChangedError, getContentFileChanges, saveMigration } from './save';

/**
 * @import { ContentFieldChange, MigrationPlan } from '$lib/types/private';
 */

const {
  mockBackend,
  mockEnsureVerifiedSession,
  mockCheckForRemoteChanges,
  mockUpdateCache,
  mockPlanMigration,
  mockIsSamePlan,
  mockRememberSentFiles,
  mockSaveConfig,
} = vi.hoisted(() => ({
  mockBackend: { current: /** @type {any} */ (undefined) },
  mockEnsureVerifiedSession: vi.fn(),
  mockCheckForRemoteChanges: vi.fn(),
  mockUpdateCache: vi.fn(),
  mockPlanMigration: vi.fn(),
  mockIsSamePlan: vi.fn(),
  mockRememberSentFiles: vi.fn(),
  mockSaveConfig: vi.fn(),
}));

vi.mock('$lib/services/backends', () => ({ backend: mockBackend }));
vi.mock('$lib/services/backends/offline-session', () => ({
  ensureVerifiedSession: mockEnsureVerifiedSession,
}));
vi.mock('$lib/services/backends/refresh', () => ({
  checkForRemoteChanges: mockCheckForRemoteChanges,
  suspendChecksWhile: vi.fn((commit) => commit()),
}));
vi.mock('$lib/services/backends/save', () => ({
  getCommitAuthor: vi.fn(() => ({ name: 'Someone', email: '' })),
  updateCache: mockUpdateCache,
}));
vi.mock('$lib/services/config/editor/migration/plan', () => ({
  planMigration: mockPlanMigration,
  isSamePlan: mockIsSamePlan,
}));
vi.mock('$lib/services/config/editor/migration/sent-files', () => ({
  rememberSentFiles: mockRememberSentFiles,
}));
vi.mock('$lib/services/config/editor/save', async (importOriginal) => ({
  ...(await importOriginal()),
  saveConfig: mockSaveConfig,
}));

const source = { url: 'https://example.com/admin/config.yml', type: 'yaml', text: 'a' };
const file = { path: 'admin/config.yml', text: 'b', matched: true };
const config = { collections: [] };
const changes = /** @type {ContentFieldChange[]} */ (/** @type {any} */ ([{ id: '1' }]));

/** @type {MigrationPlan} */
const plan = {
  changes: [
    { action: 'update', path: 'content/a.md', data: 'a' },
    { action: 'update', path: 'admin/config.yml', data: 'x' },
  ],
  collections: [],
  fileCount: 2,
  skipped: [],
};

const commit = { sha: 'abc', files: {} };
const args = { source, file, config, changes, plan };

describe('getContentFileChanges()', () => {
  test('leaves out the configuration file', () => {
    expect(getContentFileChanges(plan, 'admin/config.yml')).toEqual([plan.changes[0]]);
  });
});

describe('saveMigration()', () => {
  beforeEach(() => {
    mockBackend.current = { isGit: true };
    mockCheckForRemoteChanges.mockResolvedValue(undefined);
    mockPlanMigration.mockResolvedValue(plan);
    mockIsSamePlan.mockReturnValue(true);
    mockSaveConfig.mockResolvedValue(commit);
    mockUpdateCache.mockResolvedValue(undefined);
  });

  test('commits the configuration and the content together, then caches the content', async () => {
    await saveMigration(args);

    expect(mockEnsureVerifiedSession).toHaveBeenCalled();
    expect(mockPlanMigration).toHaveBeenCalledWith(changes);
    expect(mockIsSamePlan).toHaveBeenCalledWith(plan, plan);
    expect(mockSaveConfig).toHaveBeenCalledExactlyOnceWith({
      source,
      file,
      config,
      changes: [plan.changes[0]],
    });
    expect(mockRememberSentFiles).not.toHaveBeenCalled();
    expect(mockUpdateCache).toHaveBeenCalledWith({
      changes: [plan.changes[0]],
      commit: { ...commit, author: { name: 'Someone', email: '' } },
    });
  });

  test('doesn’t cache the files without a Git backend', async () => {
    mockBackend.current = { isGit: false };

    await saveMigration(args);

    expect(mockSaveConfig).toHaveBeenCalled();
    expect(mockUpdateCache).not.toHaveBeenCalled();
  });

  test('succeeds even if the cache can’t be updated', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    mockUpdateCache.mockRejectedValue(new Error('Quota'));

    await expect(saveMigration(args)).resolves.toBeUndefined();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  test('doesn’t go on when the repository can’t be checked', async () => {
    mockCheckForRemoteChanges.mockRejectedValue(new Error('Offline'));

    await expect(saveMigration(args)).rejects.toThrow('Offline');
    expect(mockSaveConfig).not.toHaveBeenCalled();
  });

  test('asks for confirmation again when the content has changed', async () => {
    const latestPlan = { ...plan, fileCount: 3 };

    mockPlanMigration.mockResolvedValue(latestPlan);
    mockIsSamePlan.mockReturnValue(false);

    const error = await saveMigration(args).catch((ex) => ex);

    expect(error).toBeInstanceOf(ContentChangedError);
    expect(error.plan).toBe(latestPlan);
    expect(mockSaveConfig).not.toHaveBeenCalled();
  });

  test('passes on a conflict of the configuration file', async () => {
    mockSaveConfig.mockRejectedValue(new ConfigFileConflictError());

    await expect(saveMigration(args)).rejects.toThrow(ConfigFileConflictError);
    expect(mockRememberSentFiles).toHaveBeenCalledWith([plan.changes[0]]);
    expect(mockUpdateCache).not.toHaveBeenCalled();
  });
});
