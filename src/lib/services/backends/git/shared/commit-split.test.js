import { describe, expect, test, vi } from 'vitest';

import { saveProgress } from '$lib/services/backends/commit-progress';
import {
  createCommitTracker,
  estimateRemainingCommits,
  getPayloadSize,
  runSplitCommits,
  sortAdditions,
  takeAdditions,
} from '$lib/services/backends/git/shared/commit-split';
import { repositoryHead } from '$lib/services/backends/git/shared/head';

describe('sortAdditions', () => {
  /**
   * Create a file addition.
   * @param {number} index Index.
   * @param {boolean} [isText] Whether the file is a text file, like an entry.
   * @returns {any} File addition.
   */
  const addition = (index, isText = false) => ({
    index,
    path: `file-${index}`,
    contents: 'a',
    data: isText ? 'text' : new Blob(['x']),
  });

  test('puts text files last', () => {
    const entry = addition(0, true);
    const image1 = addition(1);
    const image2 = addition(2);

    expect(sortAdditions([entry, image1, image2])).toEqual({
      queue: [image1, image2, entry],
      addedAgain: [],
    });
  });

  test('sets aside a file deleted and added again at the same path', () => {
    const addedAgain = addition(0);
    const image = addition(1);

    expect(sortAdditions([addedAgain, image], new Set(['file-0']))).toEqual({
      queue: [image],
      addedAgain: [addedAgain],
    });
  });
});

describe('takeAdditions', () => {
  /**
   * Create a file addition.
   * @param {number} index Index.
   * @param {number} size Size of the encoded contents.
   * @returns {any} File addition.
   */
  const addition = (index, size) => ({
    index,
    path: `file-${index}`,
    contents: 'a'.repeat(size),
  });

  test('takes as many additions as fit', () => {
    const queue = [addition(0, 40), addition(1, 60), addition(2, 1)];

    expect(takeAdditions(queue, 100)).toEqual([addition(0, 40), addition(1, 60)]);
    expect(queue).toEqual([addition(2, 1)]);
  });

  test('takes a single addition over the size on its own', () => {
    const queue = [addition(0, 200), addition(1, 1)];

    expect(takeAdditions(queue, 100)).toEqual([addition(0, 200)]);
    expect(queue).toEqual([addition(1, 1)]);
  });

  test('takes nothing from an empty queue', () => {
    expect(takeAdditions([], 100)).toEqual([]);
  });
});

describe('getPayloadSize', () => {
  test('adds up the size of the encoded contents', () => {
    expect(getPayloadSize(/** @type {any[]} */ ([{ contents: 'abc' }, { contents: 'de' }]))).toBe(
      5,
    );
  });

  test('takes no additions for an empty payload', () => {
    expect(getPayloadSize([])).toBe(0);
  });
});

describe('estimateRemainingCommits', () => {
  test('divides the payload by the commit size, rounding up', () => {
    const queue = /** @type {any[]} */ ([{ contents: 'a'.repeat(150) }, { contents: 'a' }]);

    expect(estimateRemainingCommits(queue, 100)).toBe(2);
    expect(estimateRemainingCommits(queue, 50)).toBe(4);
  });

  test('counts the last commit even without additions left', () => {
    expect(estimateRemainingCommits([], 100)).toBe(1);
  });
});

describe('runSplitCommits', () => {
  /**
   * Create a queue of file additions of the given sizes.
   * @param {number[]} sizes Sizes.
   * @returns {any[]} Additions.
   */
  const createQueue = (sizes) =>
    sizes.map((size, index) => ({ index, path: `file-${index}`, contents: 'x'.repeat(size) }));

  const uploadFailure = new Error('Failed to send the request');

  test('commits the additions in groups, the last one with the rest', async () => {
    /** @type {any[]} */
    const calls = [];

    const result = await runSplitCommits({
      queue: createQueue([4, 4, 4]),
      payloadSize: 8,
      commitGroup: vi.fn(async ({ group, isLast, commitCount }) => {
        calls.push([group.map((/** @type {any} */ { path }) => path), isLast, commitCount]);

        return `commit-${commitCount}`;
      }),
      isBranchUnmoved: vi.fn(),
    });

    expect(calls).toEqual([
      [['file-0', 'file-1'], false, 0],
      [['file-2'], true, 1],
    ]);
    expect(result).toBe('commit-1');
    expect(saveProgress.current).toBeUndefined();
  });

  test('makes a single commit for no additions', async () => {
    const commitGroup = vi.fn(async () => 'commit');

    await runSplitCommits({ queue: [], payloadSize: 8, commitGroup, isBranchUnmoved: vi.fn() });

    expect(commitGroup).toHaveBeenCalledExactlyOnceWith({
      group: [],
      isLast: true,
      commitCount: 0,
    });
  });

  test('retries a failed upload with half the files while the branch hasn’t moved', async () => {
    /** @type {string[][]} */
    const groups = [];
    const getNextPayloadSize = vi.fn(({ timedOutSize }) => timedOutSize + 100);

    await runSplitCommits({
      queue: createQueue([4, 4, 4, 4]),
      payloadSize: 16,
      commitGroup: vi.fn(async ({ group }) => {
        groups.push(group.map((/** @type {any} */ { path }) => path));

        if (group.length > 2) {
          throw uploadFailure;
        }

        return 'commit';
      }),
      isBranchUnmoved: vi.fn(async () => true),
      getNextPayloadSize,
    });

    expect(groups).toEqual([
      ['file-0', 'file-1', 'file-2', 'file-3'],
      ['file-0', 'file-1'],
      ['file-2', 'file-3'],
    ]);
    // The size that failed is passed on, for the following commits to stay below it
    expect(getNextPayloadSize).toHaveBeenCalledWith(
      expect.objectContaining({ groupSize: 8, timedOutSize: 16 }),
    );
  });

  test('throws an error it can’t retry, after the failure callback', async () => {
    const onFailure = vi.fn();
    const conflict = new Error('Conflict');
    let count = 0;

    await expect(
      runSplitCommits({
        queue: createQueue([4, 4]),
        payloadSize: 4,
        commitGroup: vi.fn(async () => {
          count += 1;

          if (count === 2) {
            throw conflict;
          }

          return 'commit';
        }),
        isBranchUnmoved: vi.fn(async () => true),
        onFailure,
      }),
    ).rejects.toBe(conflict);
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(conflict, { commitCount: 1 });
    expect(saveProgress.current).toBeUndefined();
  });

  test('doesn’t retry a single file, or once the branch has moved', async () => {
    const isBranchUnmoved = vi.fn(async () => false);

    await expect(
      runSplitCommits({
        queue: createQueue([4]),
        payloadSize: 8,
        commitGroup: vi.fn(async () => {
          throw uploadFailure;
        }),
        isBranchUnmoved,
      }),
    ).rejects.toBe(uploadFailure);
    expect(isBranchUnmoved).not.toHaveBeenCalled();

    await expect(
      runSplitCommits({
        queue: createQueue([4, 4]),
        payloadSize: 8,
        commitGroup: vi.fn(async () => {
          throw uploadFailure;
        }),
        isBranchUnmoved,
      }),
    ).rejects.toBe(uploadFailure);
    expect(isBranchUnmoved).toHaveBeenCalledOnce();
  });
});

describe('createCommitTracker', () => {
  const refused = new Error('Server responded with an error', { cause: { status: 409 } });
  /**
   * Check whether a commit has been refused over a file changed since.
   * @param {any} ex Error.
   * @returns {boolean} Result.
   */
  const isConflict = (ex) => ex?.cause?.status === 409;

  /**
   * Create a tracker for the configured branch.
   * @param {object} [overrides] Arguments to replace.
   * @returns {ReturnType<typeof createCommitTracker>} Tracker.
   */
  const createTracker = (overrides = {}) =>
    createCommitTracker({
      expectedHead: 'head0',
      startHead: 'head0',
      fetchBranchHead: vi.fn().mockResolvedValue('head0'),
      fetchLastCommit: vi.fn().mockResolvedValue({ hash: 'colleague' }),
      isRefusal: isConflict,
      ...overrides,
    });

  test('reports a parent the save doesn’t know about', () => {
    const tracker = createTracker();

    tracker.recordCommit({ sha: 'c1', parentSha: 'head0', commitCount: 0 });
    expect(tracker.parentSha).toBe('head0');
    tracker.recordCommit({ sha: 'c2', parentSha: 'c1', commitCount: 1 });
    expect(tracker.parentSha).toBe('head0');
    tracker.recordCommit({ sha: 'c3', parentSha: 'colleague', commitCount: 2 });
    expect(tracker.parentSha).toBe('colleague');
    expect(tracker.previousHead).toBe('c3');
  });

  test('reuses the head found after a failure, and looks it up otherwise', async () => {
    const fetchBranchHead = vi.fn().mockResolvedValue('head0');
    const tracker = createTracker({ fetchBranchHead });

    tracker.keepFailedHead('moved');
    expect(await tracker.isBranchUnmoved()).toBe(false);
    expect(fetchBranchHead).not.toHaveBeenCalled();

    tracker.startCommit();
    expect(await tracker.isBranchUnmoved()).toBe(true);
    expect(fetchBranchHead).toHaveBeenCalledOnce();
  });

  test('never takes a failed lookup for an unmoved branch', async () => {
    const tracker = createTracker({
      startHead: undefined,
      fetchBranchHead: vi.fn().mockRejectedValue(new Error('offline')),
    });

    expect(await tracker.isBranchUnmoved()).toBe(false);
  });

  test('reports a refused commit as a moved branch when a colleague has committed', async () => {
    const tracker = createTracker();

    tracker.keepFailedHead('colleague');
    await expect(tracker.onFailure(refused, { commitCount: 0 })).rejects.toThrow(
      'The branch has moved since the site data was loaded.',
    );
  });

  test('looks the head up for the check when it wasn’t found after the failure', async () => {
    const fetchLastCommit = vi.fn().mockResolvedValue({ hash: 'head0' });
    const tracker = createTracker({ fetchLastCommit });

    await tracker.onFailure(refused, { commitCount: 0 });
    expect(fetchLastCommit).toHaveBeenCalledOnce();
  });

  test('leaves a branch that is gone, or another failure, to the original error', async () => {
    const fetchLastCommit = vi.fn();
    const tracker = createTracker({ fetchLastCommit });

    tracker.keepFailedHead(null);
    await tracker.onFailure(refused, { commitCount: 0 });
    tracker.keepFailedHead(undefined);
    await tracker.onFailure(new Error('Server error', { cause: { status: 500 } }), {
      commitCount: 0,
    });
    expect(fetchLastCommit).not.toHaveBeenCalled();
  });

  test('takes the last commit made as the known head after a partial failure', async () => {
    const tracker = createTracker();

    repositoryHead.current = 'head0';
    tracker.recordCommit({ sha: 'c1', parentSha: 'head0', commitCount: 0 });
    await tracker.onFailure(new Error('Server error'), { commitCount: 1 });
    expect(repositoryHead.current).toBe('c1');

    // A commit on top of a colleague’s isn’t taken
    const other = createTracker();

    repositoryHead.current = 'head0';
    other.recordCommit({ sha: 'c1', parentSha: 'colleague', commitCount: 0 });
    await other.onFailure(new Error('Server error'), { commitCount: 1 });
    expect(repositoryHead.current).toBe('head0');
  });

  test('leaves the known head alone on a workflow branch', async () => {
    const tracker = createTracker({ expectedHead: undefined, startHead: 'branch-head' });

    repositoryHead.current = 'head0';
    tracker.recordCommit({ sha: 'c1', parentSha: 'branch-head', commitCount: 0 });
    await tracker.onFailure(refused, { commitCount: 1 });
    expect(repositoryHead.current).toBe('head0');
  });
});
