import { sleep } from '@sveltia/utils/misc';
import { describe, expect, test, vi } from 'vitest';

import { saveProgress } from '$lib/services/backends/commit-progress';
import {
  createAddition,
  createCommitTracker,
  DEFAULT_COMMIT_RETRY_DELAYS,
  encodeAdditions,
  encodeContents,
  estimateRemainingCommits,
  getCommitRetryDelay,
  getEncodedSize,
  getPayloadSize,
  MAX_COMMIT_RETRY_DELAY,
  runSplitCommits,
  sortAdditions,
  SPLIT_COMMIT_COOLDOWN,
  takeAdditions,
} from '$lib/services/backends/git/shared/commit-split';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { FILE_READ_CONCURRENCY } from '$lib/services/utils/scheduling';
import { createConcurrencyProbe, createTrackedFile } from '$lib/test/concurrency';

vi.mock('@sveltia/utils/misc', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  sleep: vi.fn().mockResolvedValue(undefined),
}));

describe('getEncodedSize', () => {
  test('gives the length of the Base64-encoded contents without encoding them', async () => {
    const file = new File([new Uint8Array(10)], 'a.bin');

    expect(getEncodedSize(file)).toBe(16);
    expect(getEncodedSize(file)).toBe((await encodeContents(file)).length);
    // Text is encoded as UTF-8
    expect(getEncodedSize('é')).toBe((await encodeContents('é')).length);
    expect(getEncodedSize(undefined)).toBe(0);
  });

  test('gives the length of text sent as is', () => {
    expect(getEncodedSize('éé', { encodeText: false })).toBe(2);
    // A binary file is still encoded
    expect(getEncodedSize(new File(['abcd'], 'a.bin'), { encodeText: false })).toBe(8);
  });
});

describe('encodeContents', () => {
  test('encodes a file or text as Base64', async () => {
    expect(await encodeContents(new File(['abc'], 'a.bin'))).toBe('YWJj');
    expect(await encodeContents('abc')).toBe('YWJj');
    expect(await encodeContents(undefined)).toBe('');
  });

  test('leaves text as is if asked', async () => {
    expect(await encodeContents('abc', { encodeText: false })).toBe('abc');
    expect(await encodeContents(new File(['abc'], 'a.bin'), { encodeText: false })).toBe('YWJj');
  });
});

describe('createAddition', () => {
  test('sizes the addition without encoding it', () => {
    const data = new File(['abcd'], 'a.bin');

    expect(createAddition({ index: 1, path: 'a.bin', data })).toEqual({
      index: 1,
      path: 'a.bin',
      size: 8,
      data,
    });
    expect(createAddition({ index: 0, path: 'a.md', data: 'abcd' }, { encodeText: false })).toEqual(
      { index: 0, path: 'a.md', size: 4, data: 'abcd' },
    );
  });
});

describe('encodeAdditions', () => {
  test('returns encoded copies, leaving the additions as they are', async () => {
    const additions = [
      createAddition({ index: 0, path: 'a.bin', data: new File(['abc'], 'a.bin') }),
      createAddition({ index: 1, path: 'a.md', data: 'text' }, { encodeText: false }),
    ];

    const encoded = await encodeAdditions(additions, { encodeText: false });

    expect(encoded).toEqual([
      { ...additions[0], contents: 'YWJj' },
      { ...additions[1], contents: 'text' },
    ]);
    expect(additions[0]).not.toHaveProperty('contents');
  });

  test('reads only a few files at a time', async () => {
    const probe = createConcurrencyProbe();

    const additions = Array.from({ length: FILE_READ_CONCURRENCY * 3 }, (_, index) =>
      createAddition({ index, path: `${index}.bin`, data: createTrackedFile(probe) }),
    );

    expect(await encodeAdditions(additions)).toHaveLength(additions.length);
    expect(probe.max).toBe(FILE_READ_CONCURRENCY);
  });
});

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
    size: 1,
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
    size,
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
    expect(getPayloadSize(/** @type {any[]} */ ([{ size: 3 }, { size: 2 }]))).toBe(5);
  });

  test('takes no additions for an empty payload', () => {
    expect(getPayloadSize([])).toBe(0);
  });
});

describe('estimateRemainingCommits', () => {
  test('divides the payload by the commit size, rounding up', () => {
    const queue = /** @type {any[]} */ ([{ size: 150 }, { size: 1 }]);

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
    sizes.map((size, index) => ({ index, path: `file-${index}`, size }));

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

  test('names the service in the progress reported', async () => {
    /** @type {any[]} */
    const reported = [];

    await runSplitCommits({
      queue: createQueue([4, 4]),
      payloadSize: 4,
      commitGroup: vi.fn(async () => {
        reported.push(saveProgress.current?.service);

        return 'commit';
      }),
      isBranchUnmoved: vi.fn(),
      serviceLabel: 'Forgejo',
    });

    expect(reported).toEqual(['Forgejo', 'Forgejo']);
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

  test('sends a commit without additions again after a temporary failure', async () => {
    const rateLimited = new Error('Too Many Requests', { cause: { status: 429 } });
    const commitGroup = vi.fn().mockRejectedValueOnce(rateLimited).mockResolvedValue('commit');

    await expect(
      runSplitCommits({
        queue: [],
        payloadSize: 8,
        commitGroup,
        isBranchUnmoved: vi.fn(),
        isTemporaryFailure: vi.fn(() => true),
      }),
    ).resolves.toBe('commit');

    expect(commitGroup).toHaveBeenCalledTimes(2);
    expect(commitGroup).toHaveBeenLastCalledWith({ group: [], isLast: true, commitCount: 0 });
  });

  test('doesn’t halve a failed upload of empty files, which can’t get any smaller', async () => {
    const commitGroup = vi.fn().mockRejectedValue(uploadFailure);
    const isBranchUnmoved = vi.fn(async () => true);

    await expect(
      runSplitCommits({ queue: createQueue([0, 0]), payloadSize: 8, commitGroup, isBranchUnmoved }),
    ).rejects.toBe(uploadFailure);

    expect(commitGroup).toHaveBeenCalledOnce();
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

  test('waits between commits, but not before the first or after the last', async () => {
    const commitGroup = vi.fn(async () => {
      // The wait comes after the previous commit, not before this one
      expect(sleep).toHaveBeenCalledTimes(commitGroup.mock.calls.length - 1);

      return 'commit';
    });

    await runSplitCommits({
      queue: createQueue([4, 4, 4]),
      payloadSize: 4,
      commitGroup,
      isBranchUnmoved: vi.fn(),
      cooldown: 1000,
    });

    expect(commitGroup).toHaveBeenCalledTimes(3);
    expect(vi.mocked(sleep).mock.calls).toEqual([[1000], [1000]]);
  });

  test('waits a second between commits by default, or not at all if told so', async () => {
    await runSplitCommits({
      queue: createQueue([4, 4]),
      payloadSize: 4,
      commitGroup: vi.fn(async () => 'commit'),
      isBranchUnmoved: vi.fn(),
    });

    expect(sleep).toHaveBeenCalledExactlyOnceWith(SPLIT_COMMIT_COOLDOWN);

    await runSplitCommits({
      queue: createQueue([4, 4]),
      payloadSize: 4,
      commitGroup: vi.fn(async () => 'commit'),
      isBranchUnmoved: vi.fn(),
      cooldown: 0,
    });

    expect(sleep).toHaveBeenCalledOnce();
  });

  test('sends a commit that failed temporarily again at the same size after a wait', async () => {
    const rateLimited = new Error('Too Many Requests', { cause: { status: 429 } });
    /** @type {any[]} */
    const calls = [];
    const isBranchUnmoved = vi.fn(async () => true);
    /** @type {any[]} */
    const progress = [];

    vi.mocked(sleep).mockImplementationOnce(async () => {
      progress.push(saveProgress.current?.phase);
    });

    const result = await runSplitCommits({
      queue: createQueue([4, 4, 4, 4]),
      payloadSize: 8,
      commitGroup: vi.fn(async ({ group, commitCount }) => {
        calls.push([group.map((/** @type {any} */ { path }) => path), commitCount]);

        if (calls.length === 2) {
          throw rateLimited;
        }

        return `commit-${commitCount}`;
      }),
      isBranchUnmoved,
      isTemporaryFailure: vi.fn((ex) => ex?.cause?.status === 429),
      cooldown: 0,
    });

    // The group isn’t halved
    expect(calls).toEqual([
      [['file-0', 'file-1'], 0],
      [['file-2', 'file-3'], 1],
      [['file-2', 'file-3'], 1],
    ]);
    expect(result).toBe('commit-1');
    expect(isBranchUnmoved).not.toHaveBeenCalled();
    expect(sleep).toHaveBeenCalledExactlyOnceWith(DEFAULT_COMMIT_RETRY_DELAYS[0]);
    // The wait is reported, so the save doesn’t look stuck
    expect(progress).toEqual(['retrying']);
  });

  test('gives up on a temporary failure after three attempts in a row', async () => {
    const rateLimited = new Error('Too Many Requests', { cause: { status: 429 } });
    const onFailure = vi.fn();

    const commitGroup = vi.fn(async () => {
      throw rateLimited;
    });

    await expect(
      runSplitCommits({
        queue: createQueue([4]),
        payloadSize: 8,
        commitGroup,
        isBranchUnmoved: vi.fn(),
        onFailure,
        isTemporaryFailure: vi.fn(() => true),
      }),
    ).rejects.toBe(rateLimited);
    expect(commitGroup).toHaveBeenCalledTimes(3);
    expect(vi.mocked(sleep).mock.calls).toEqual([[2000], [4000]]);
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(rateLimited, { commitCount: 0 });
    expect(saveProgress.current).toBeUndefined();
  });

  test('starts counting the temporary failures over after a commit has gone through', async () => {
    const rateLimited = new Error('Too Many Requests', { cause: { status: 429 } });
    let count = 0;

    // Two failures, a commit, then two more failures and a commit: never three in a row
    await runSplitCommits({
      queue: createQueue([4, 4]),
      payloadSize: 4,
      commitGroup: vi.fn(async () => {
        count += 1;

        if ([1, 2, 4, 5].includes(count)) {
          throw rateLimited;
        }

        return 'commit';
      }),
      isBranchUnmoved: vi.fn(),
      isTemporaryFailure: vi.fn(() => true),
      cooldown: 1000,
    });

    expect(count).toBe(6);
    expect(vi.mocked(sleep).mock.calls).toEqual([[2000], [4000], [1000], [2000], [4000]]);
  });

  test('waits as long as the service asks, but not much longer than a minute', async () => {
    const commitGroup = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('Too Many Requests', { cause: { status: 429, retryAfter: 5000 } }),
      );

    commitGroup.mockResolvedValue('commit');

    await runSplitCommits({
      queue: createQueue([4]),
      payloadSize: 8,
      commitGroup,
      isBranchUnmoved: vi.fn(),
      isTemporaryFailure: vi.fn(() => true),
    });

    expect(sleep).toHaveBeenCalledExactlyOnceWith(5000);

    const tooLong = new Error('Too Many Requests', {
      cause: { status: 429, retryAfter: MAX_COMMIT_RETRY_DELAY + 1 },
    });

    await expect(
      runSplitCommits({
        queue: createQueue([4]),
        payloadSize: 8,
        commitGroup: vi.fn().mockRejectedValue(tooLong),
        isBranchUnmoved: vi.fn(),
        isTemporaryFailure: vi.fn(() => true),
      }),
    ).rejects.toBe(tooLong);
    expect(sleep).toHaveBeenCalledOnce();
  });

  test('waits as long and retries as often as the caller says', async () => {
    const rateLimited = new Error('Too Many Requests', { cause: { status: 429 } });
    const commitGroup = vi.fn().mockRejectedValue(rateLimited);

    await expect(
      runSplitCommits({
        queue: createQueue([4]),
        payloadSize: 8,
        commitGroup,
        isBranchUnmoved: vi.fn(),
        isTemporaryFailure: vi.fn(() => true),
        retryDelays: [15_000, 30_000, 60_000],
      }),
    ).rejects.toBe(rateLimited);
    expect(commitGroup).toHaveBeenCalledTimes(4);
    expect(vi.mocked(sleep).mock.calls).toEqual([[15_000], [30_000], [60_000]]);
  });

  test('gives a halved group attempts of its own', async () => {
    const rateLimited = new Error('Too Many Requests', { cause: { status: 429 } });
    let count = 0;

    // Two temporary failures and an upload failure on the whole group, then two more temporary
    // failures on its first half: never three in a row on the same group
    await runSplitCommits({
      queue: createQueue([4, 4]),
      payloadSize: 8,
      commitGroup: vi.fn(async () => {
        count += 1;

        if (count === 3) {
          throw uploadFailure;
        }

        if ([1, 2, 4, 5].includes(count)) {
          throw rateLimited;
        }

        return 'commit';
      }),
      isBranchUnmoved: vi.fn(async () => true),
      isTemporaryFailure: vi.fn((ex) => ex === rateLimited),
    });

    expect(count).toBe(7);
  });
});

describe('getCommitRetryDelay', () => {
  test('takes the planned wait when the service doesn’t ask for one', () => {
    expect(getCommitRetryDelay(new Error(), 2000)).toBe(2000);
    expect(getCommitRetryDelay(undefined, 4000)).toBe(4000);
  });

  test('waits at least as long as the service asks', () => {
    expect(getCommitRetryDelay({ cause: { retryAfter: 3000 } }, 2000)).toBe(3000);
    expect(getCommitRetryDelay({ cause: { retryAfter: 1000 } }, 4000)).toBe(4000);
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

  /**
   * Make a commit request fail, finding the given head after it.
   * @param {ReturnType<typeof createCommitTracker>} tracker Tracker.
   * @param {string | null | undefined} head Head found.
   */
  const failWithHead = async (tracker, head) => {
    await tracker
      .sendCommit(
        () => Promise.reject(refused),
        async () => ({ head }),
      )
      .catch(() => undefined);
  };

  test('sends a commit, taking one that has landed after a failure', async () => {
    const tracker = createTracker();
    const findLanded = vi.fn().mockResolvedValue({ head: 'c1', commit: { id: 'c1' } });

    await expect(tracker.sendCommit(async () => ({ id: 'c0' }), findLanded)).resolves.toEqual({
      id: 'c0',
    });
    expect(findLanded).not.toHaveBeenCalled();
    await expect(tracker.sendCommit(() => Promise.reject(refused), findLanded)).resolves.toEqual({
      id: 'c1',
    });
    expect(findLanded).toHaveBeenCalledWith(refused);
    // The original error stands when the commit hasn’t landed
    await expect(
      tracker.sendCommit(
        () => Promise.reject(refused),
        async () => ({ head: 'head0' }),
      ),
    ).rejects.toBe(refused);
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

    await failWithHead(tracker, 'moved');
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

    await failWithHead(tracker, 'colleague');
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

    await failWithHead(tracker, null);
    await tracker.onFailure(refused, { commitCount: 0 });
    await failWithHead(tracker, undefined);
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
