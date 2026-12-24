import { IndexedDB } from '@sveltia/utils/storage';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { branchSelection, changeSet } from '$lib/services/backends/branch-selection';
import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import { loadCachedFiles } from '$lib/services/backends/git/shared/offline';
import { user } from '$lib/services/user/account.svelte';
import { NetworkError } from '$lib/services/utils/networking';

const rootDir = vi.hoisted(() => ({ current: '' }));

vi.mock('$lib/services/backends/root-dir', () => ({
  /**
   * Get the root directory set by a test.
   * @returns {string} Directory.
   */
  getRootDir: () => rootDir.current,
}));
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

describe('loadCachedFiles() in a contributor’s change set', () => {
  const id = 'spring-launch-3f2a9c';
  const setBranch = `cms/=changes/${id}`;
  const forkBranch = `cms/alice/website/=changes/${id}`;

  beforeEach(() => {
    changeSet.current = { id, branch: setBranch };
    metaEntries.push(['branch', forkBranch], ['branch_overridden', true]);
  });

  afterEach(() => {
    changeSet.current = undefined;
    branchSelection.current = { branch: undefined, overridden: false };
    rootDir.current = '';
  });

  test('takes the branch the set has in the user’s fork', async () => {
    const target = { ...repository, branch: setBranch };

    await loadCachedFiles(target);

    expect(target.branch).toBe(forkBranch);
    expect(changeSet.current).toEqual({ id, branch: forkBranch });
    await expect(
      vi.mocked(fetchAndParseFiles).mock.calls[0][0].fetchDefaultBranchName(),
    ).resolves.toBe(forkBranch);
  });

  test('matches the root directory and base branch, and the login in any case', async () => {
    rootDir.current = 'apps/blog';
    branchSelection.current = { branch: 'staging', overridden: true };
    changeSet.current = { id, branch: `cms/apps/blog/=staging/=changes/${id}` };
    user.account = /** @type {any} */ ({ backendName: 'github', id: 1, login: 'Alice' });
    metaEntries.push(
      ['owner', JSON.stringify(['github', 1, 'Alice'])],
      ['branch', `cms/alice/website/apps/blog/=staging/=changes/${id}`],
    );

    await loadCachedFiles({ ...repository, branch: changeSet.current.branch });

    expect(fetchAndParseFiles).toHaveBeenCalledOnce();
  });

  test.each([
    ['another set', 'cms/alice/website/=changes/other-3f2a9c'],
    ['someone else’s fork', `cms/mallory/website/=changes/${id}`],
    ['another base branch', `cms/alice/website/=staging/=changes/${id}`],
    ['another root directory', `cms/alice/website/apps/blog/=changes/${id}`],
    ['a regular branch', 'main'],
    ['no branch', undefined],
  ])('refuses the cache of %s', async (_label, cached) => {
    metaEntries.push(['branch', cached]);

    await expect(loadCachedFiles({ ...repository, branch: setBranch })).rejects.toBeInstanceOf(
      NetworkError,
    );
    expect(changeSet.current?.branch).toBe(setBranch);
    expect(fetchAndParseFiles).not.toHaveBeenCalled();
  });

  test('leaves the set alone when another user made the cache', async () => {
    metaEntries.push(['owner', JSON.stringify(['github', 2, 'bob'])]);

    await expect(loadCachedFiles({ ...repository, branch: setBranch })).rejects.toBeInstanceOf(
      NetworkError,
    );
    expect(changeSet.current?.branch).toBe(setBranch);
  });
});
