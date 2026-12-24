import { beforeEach, describe, expect, test } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { getChangeSetBranchName } from '$lib/services/workflow/branch';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

import { fetchOpenRequests, openReadCache, skipsFileContents, skipsFiles } from './workflow-reads';

/**
 * @import { ForkHead } from '$lib/types/private';
 */

/**
 * Create a file as listed, with nothing read yet.
 * @returns {any} File.
 */
const listed = () => ({ path: 'a.md', sha: '', size: 0, deleted: false });
const read = { path: 'a.md', sha: 's1', size: 2, text: 'hi', deleted: false };

describe('workflow reads', () => {
  beforeEach(() => {
    dataGeneration.current += 1;
    changeSet.current = undefined;
    forkedRepository.current = undefined;
  });

  test('gives back a file read at the same commit only', () => {
    openReadCache().rememberFile({ headSHA: 'c1' }, read);

    const file = listed();

    expect(openReadCache().restoreFile({ headSHA: 'c1' }, file)).toBe(true);
    expect(file).toEqual(read);
    expect(openReadCache().restoreFile({ headSHA: 'c2' }, listed())).toBe(false);
    expect(openReadCache().restoreFile({}, listed())).toBe(false);
    expect(openReadCache().restoreFile({ headSHA: 'c1' }, { ...listed(), path: 'b.md' })).toBe(
      false,
    );
  });

  test('keeps what is read in a fork apart', () => {
    const cache = openReadCache();
    const fork = /** @type {ForkHead} */ ({ owner: 'someone', repo: 'repo' });

    cache.rememberFile({ headSHA: 'c1', fork }, read);

    expect(cache.restoreFile({ headSHA: 'c1' }, listed())).toBe(false);
    expect(cache.restoreFile({ headSHA: 'c1', fork: { ...fork, owner: 'me' } }, listed())).toBe(
      false,
    );
    expect(cache.restoreFile({ headSHA: 'c1', fork }, listed())).toBe(true);
  });

  test('keeps nothing without a commit or blob, or of a missing file', () => {
    const cache = openReadCache();

    cache.rememberFile({}, read);
    cache.rememberFile({ headSHA: 'c1' }, { ...read, sha: '' });
    cache.rememberFile({ headSHA: 'c1' }, { ...read, deleted: true });

    expect(cache.restoreFile({ headSHA: 'c1' }, listed())).toBe(false);
  });

  test('gives back a copy of a file list for the same key only', () => {
    const files = [listed()];

    openReadCache().rememberFileList(1, 'k', files);
    openReadCache().rememberFileList(2, undefined, files);
    files[0].sha = 'changed';

    const restored = openReadCache().restoreFileList(1, 'k');

    expect(restored).toEqual([listed()]);
    /** @type {any} */ (restored)[0].sha = 'changed';
    expect(openReadCache().restoreFileList(1, 'k')).toEqual([listed()]);
    expect(openReadCache().restoreFileList(1, 'other')).toBeUndefined();
    expect(openReadCache().restoreFileList(1, undefined)).toBeUndefined();
    expect(openReadCache().restoreFileList(2, undefined)).toBeUndefined();
  });

  test('forgets everything once the session is over', () => {
    const before = openReadCache();

    before.rememberFile({ headSHA: 'c1' }, read);
    before.rememberFileList(1, 'k', []);
    dataGeneration.current += 1;

    const after = openReadCache();

    // A read of the earlier session that comes back late doesn’t reach this one
    before.rememberFile({ headSHA: 'c2' }, read);

    expect(after.restoreFile({ headSHA: 'c1' }, listed())).toBe(false);
    expect(after.restoreFile({ headSHA: 'c2' }, listed())).toBe(false);
    expect(after.restoreFileList(1, 'k')).toBeUndefined();
  });

  test('forgets what is no longer listed', async () => {
    const cache = openReadCache();

    cache.rememberFile({ headSHA: 'c1' }, read);
    cache.rememberFile({ headSHA: 'c2' }, read);
    cache.rememberFileList(1, 'k', []);
    cache.rememberFileList(2, 'k', []);

    const pullRequests = /** @type {any[]} */ ([{ number: 1, headSHA: 'c1' }]);

    const listing = {
      // eslint-disable-next-line jsdoc/require-jsdoc
      fetchLabelled: async () => pullRequests,
      // eslint-disable-next-line jsdoc/require-jsdoc
      fetchFork: async () => [],
    };

    expect(await fetchOpenRequests(listing)).toBe(pullRequests);
    expect(cache.restoreFile({ headSHA: 'c1' }, listed())).toBe(true);
    expect(cache.restoreFile({ headSHA: 'c2' }, listed())).toBe(false);
    expect(cache.restoreFileList(1, 'k')).toEqual([]);
    expect(cache.restoreFileList(2, 'k')).toBeUndefined();

    // A contributor’s branches are listed in their fork instead
    forkedRepository.current = { owner: 'me', repo: 'repo' };

    expect(await fetchOpenRequests(listing)).toEqual([]);
    expect(cache.restoreFile({ headSHA: 'c1' }, listed())).toBe(false);
  });

  test('tells what an open change set leaves unused', () => {
    const set = { branch: getChangeSetBranchName('launch-123456') };
    const entry = { branch: 'cms/posts/hello' };

    expect(skipsFileContents()).toBe(false);
    expect(skipsFiles(entry)).toBe(false);

    changeSet.current = { id: 'launch-123456', branch: set.branch };

    expect(skipsFileContents()).toBe(true);
    expect(skipsFiles(entry)).toBe(true);
    expect(skipsFiles(set)).toBe(false);
  });
});
