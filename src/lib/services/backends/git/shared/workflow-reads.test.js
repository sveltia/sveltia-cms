import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { getChangeSetBranchName } from '$lib/services/workflow/branch';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

import {
  fetchOpenRequests,
  forgetAllReviews,
  forgetReviews,
  forgettingReviews,
  getListedRevision,
  MAX_REVIEW_AGE,
  openReadCache,
  readReviewsOnce,
  SETTLE_TIME,
  skipsFileContents,
  skipsFiles,
} from './workflow-reads';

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

describe('review reads', () => {
  const readReviews = vi.fn();
  const updatedDate = new Date('2026-01-01T00:00:00Z');

  /**
   * Read the reviews of pull request 1.
   * @param {object} [overrides] Arguments to override.
   * @returns {Promise<any>} Result.
   */
  const get = (overrides = {}) =>
    readReviewsOnce({ number: 1, key: 'k', updatedDate, read: readReviews, ...overrides });

  beforeEach(() => {
    dataGeneration.current += 1;
    vi.useFakeTimers({ now: new Date('2026-01-02T00:00:00Z') });
    readReviews.mockImplementation(async () => [{ id: 1 }]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('reads once for the same key, giving each caller a copy', async () => {
    const first = await get();

    first[0].id = 2;

    const second = await get();

    second[0].id = 3;

    expect(await get()).toEqual([{ id: 1 }]);
    expect(readReviews).toHaveBeenCalledOnce();
  });

  test('reads again once every review is forgotten, dropping a read under way', async () => {
    await get();
    forgetAllReviews();

    const underWay = get();

    forgetAllReviews();
    await underWay;
    await get();
    await get();

    expect(readReviews).toHaveBeenCalledTimes(3);
  });

  test('reads again for another key or session, and once it has expired', async () => {
    await get();
    await get({ key: 'k2' });
    expect(readReviews).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(MAX_REVIEW_AGE - 1);
    await get({ key: 'k2' });
    expect(readReviews).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(1);
    await get({ key: 'k2' });
    expect(readReviews).toHaveBeenCalledTimes(3);

    dataGeneration.current += 1;
    await get({ key: 'k2' });
    expect(readReviews).toHaveBeenCalledTimes(4);
  });

  test.each([
    ['just updated', new Date(Date.parse('2026-01-02T00:00:00Z') - SETTLE_TIME)],
    ['without a date', undefined],
    ['with an invalid date', new Date('nope')],
  ])('keeps nothing of a pull request %s', async (_, date) => {
    await get({ updatedDate: date });
    await get({ updatedDate: date });

    expect(readReviews).toHaveBeenCalledTimes(2);
  });

  test('keeps nothing of a failed read', async () => {
    readReviews.mockRejectedValueOnce(new Error('Failed'));
    await expect(get()).rejects.toThrow('Failed');
    await get();

    expect(readReviews).toHaveBeenCalledTimes(2);
  });

  test('forgets a pull request, along with a read under way', async () => {
    await get();
    forgetReviews(1);
    forgetReviews(undefined);
    await get();
    expect(readReviews).toHaveBeenCalledTimes(2);

    forgetReviews(1);
    readReviews.mockImplementationOnce(async () => {
      forgetReviews(1);

      return [];
    });
    await get();
    await get();
    expect(readReviews).toHaveBeenCalledTimes(4);
  });

  test('forgets after a change, whether it worked or not', async () => {
    const write = vi.fn(async (_pullRequest, value) => value);
    const change = forgettingReviews(write);

    await get();
    expect(await change({ number: 1 }, 'done')).toBe('done');
    await get();
    expect(readReviews).toHaveBeenCalledTimes(2);

    write.mockRejectedValueOnce(new Error('Failed'));
    await expect(change({ number: 1 }, '')).rejects.toThrow('Failed');
    await get();
    expect(readReviews).toHaveBeenCalledTimes(3);
  });

  test('records what was listed, and drops the reviews of what no longer is', async () => {
    const pullRequests = /** @type {any[]} */ ([
      { number: 1, headSHA: 'c1', updatedDate },
      { headSHA: 'c2' },
    ]);

    /**
     * List the pull requests.
     * @param {any[]} items Pull requests.
     * @returns {Promise<any>} Result.
     */
    const list = (items) =>
      fetchOpenRequests({
        // eslint-disable-next-line jsdoc/require-jsdoc
        fetchLabelled: async () => items,
        // eslint-disable-next-line jsdoc/require-jsdoc
        fetchFork: async () => [],
      });

    forkedRepository.current = undefined;
    await get();
    await list(pullRequests);
    expect(getListedRevision(1)).toBe(`c1 ${updatedDate.getTime()}`);
    expect(getListedRevision(2)).toBe('');
    await get();
    expect(readReviews).toHaveBeenCalledOnce();

    await list([]);
    expect(getListedRevision(1)).toBe('');
    await get();
    expect(readReviews).toHaveBeenCalledTimes(2);
  });

  test('keeps nothing when the listing says the pull request was just updated', async () => {
    await fetchOpenRequests({
      // eslint-disable-next-line jsdoc/require-jsdoc
      fetchLabelled: async () => /** @type {any[]} */ ([{ number: 1, updatedDate: new Date() }]),
      // eslint-disable-next-line jsdoc/require-jsdoc
      fetchFork: async () => [],
    });

    await get();
    await get();
    expect(readReviews).toHaveBeenCalledTimes(2);
  });

  test('gives back a file list only until it has expired', () => {
    const cache = openReadCache();

    cache.rememberFileList(1, 'k', []);
    vi.advanceTimersByTime(MAX_REVIEW_AGE);

    expect(cache.restoreFileList(1, 'k')).toEqual([]);
    expect(cache.restoreFileList(1, 'k', MAX_REVIEW_AGE)).toBeUndefined();
  });
});
