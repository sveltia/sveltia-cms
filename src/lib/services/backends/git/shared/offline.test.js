import { IndexedDB } from '@sveltia/utils/storage';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { branchSelection } from '$lib/services/backends/branch-selection';
import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import { loadCachedFiles } from '$lib/services/backends/git/shared/offline';
import { user } from '$lib/services/user/account.svelte';
import { NetworkError } from '$lib/services/utils/networking';

vi.mock('@sveltia/utils/storage', () => ({ IndexedDB: vi.fn() }));
vi.mock('$lib/services/backends/git/shared/fetch', () => ({ fetchAndParseFiles: vi.fn() }));

/** @type {any} */
const repository = { databaseName: 'github:owner/repo', branch: '' };
/** @type {[string, any][]} */
let metaEntries;

beforeEach(() => {
  metaEntries = [
    ['last_commit_hash', 'abc123'],
    ['branch', 'trunk'],
    ['owner', JSON.stringify(['github', 1, 'alice'])],
  ];
  user.account = /** @type {any} */ ({ backendName: 'github', id: 1, login: 'alice' });
  // eslint-disable-next-line func-names, prefer-arrow-callback
  vi.mocked(IndexedDB).mockImplementation(function () {
    return /** @type {any} */ ({ entries: vi.fn(async () => metaEntries) });
  });
});

describe('loadCachedFiles()', () => {
  test('loads the files as of the last commit, asking for nothing', async () => {
    await loadCachedFiles(repository);

    const args = vi.mocked(fetchAndParseFiles).mock.calls[0][0];

    expect(args.repository).toBe(repository);
    expect(args.checkAccess).toBeUndefined();
    await expect(args.fetchDefaultBranchName()).resolves.toBe('trunk');
    await expect(args.fetchLastCommit()).resolves.toEqual({ hash: 'abc123', message: '' });
    // Whatever isn’t in the cache can’t be fetched
    await expect(args.fetchFileList('abc123')).rejects.toBeInstanceOf(NetworkError);
  });

  test('never shows the files to anyone but the user who has loaded them', async () => {
    user.account = /** @type {any} */ ({ backendName: 'github', id: 2, login: 'mallory' });
    await expect(loadCachedFiles(repository)).rejects.toBeInstanceOf(NetworkError);

    // Cached before the user was recorded
    user.account = undefined;
    metaEntries = metaEntries.filter(([key]) => key !== 'owner');
    await expect(loadCachedFiles(repository)).rejects.toBeInstanceOf(NetworkError);
    expect(fetchAndParseFiles).not.toHaveBeenCalled();
  });

  test('fails without a cache, or a known branch', async () => {
    metaEntries = metaEntries.filter(([key]) => key !== 'branch');
    await loadCachedFiles(repository);
    await expect(
      vi.mocked(fetchAndParseFiles).mock.calls[0][0].fetchDefaultBranchName(),
    ).rejects.toBeInstanceOf(NetworkError);

    metaEntries = [];
    await expect(loadCachedFiles(repository)).rejects.toBeInstanceOf(NetworkError);
    expect(fetchAndParseFiles).toHaveBeenCalledOnce();
  });

  test('fails when the cache was made on a branch the URL asked for, or the other way round', async () => {
    metaEntries.push(['branch_overridden', true]);

    await expect(loadCachedFiles(repository)).rejects.toBeInstanceOf(NetworkError);

    branchSelection.current = { branch: 'trunk', overridden: true };
    await loadCachedFiles(repository);

    expect(fetchAndParseFiles).toHaveBeenCalledOnce();

    branchSelection.current = { branch: undefined, overridden: false };
  });

  test('fails when the cache was made for another branch', async () => {
    await expect(loadCachedFiles({ ...repository, branch: 'staging' })).rejects.toBeInstanceOf(
      NetworkError,
    );
    expect(fetchAndParseFiles).not.toHaveBeenCalled();

    await loadCachedFiles({ ...repository, branch: 'trunk' });

    expect(fetchAndParseFiles).toHaveBeenCalledOnce();
  });
});
