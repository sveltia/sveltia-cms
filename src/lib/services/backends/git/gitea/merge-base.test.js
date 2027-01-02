import { beforeEach, describe, expect, test, vi } from 'vitest';

import { findMergeBase } from '$lib/services/backends/git/gitea/merge-base';
import { fetchAPI } from '$lib/services/backends/git/shared/api';

vi.mock('$lib/services/backends/git/shared/api');

const repoPath = { owner: 'alice', repo: 'website' };

/**
 * Mock the commit listing.
 * @param {Record<string, string[]>} history Parents of each commit.
 * @param {number} [pageSize] Number of commits listed at once.
 */
const mockHistory = (history, pageSize = 50) => {
  vi.mocked(fetchAPI).mockImplementation(async (path) => {
    const sha = new URLSearchParams(path.split('?')[1]).get('sha') ?? '';
    /** @type {Set<string>} */
    const listed = new Set([sha]);

    listed.forEach((current) => {
      history[current].forEach((parent) => listed.add(parent));
    });

    return [...listed]
      .slice(0, pageSize)
      .map((key) => ({ sha: key, parents: history[key].map((parent) => ({ sha: parent })) }));
  });
};

/**
 * Make a history with a single line of commits.
 * @param {string} prefix Prefix of the commit SHAs.
 * @param {number} length Number of commits.
 * @param {string[]} parents Parents of the first commit.
 * @returns {Record<string, string[]>} Parents of each commit, the latest first.
 */
const createLine = (prefix, length, parents) =>
  Object.fromEntries(
    Array.from({ length }, (_, index) => [
      `${prefix}${length - index}`,
      index === length - 1 ? parents : [`${prefix}${length - index - 1}`],
    ]),
  );

describe('Gitea merge base lookup', () => {
  beforeEach(() => {
    vi.mocked(fetchAPI).mockReset();
  });

  test('finds the commit two branches fork from', async () => {
    mockHistory({ head2: ['head1'], head1: ['fork'], base1: ['fork'], fork: ['root'], root: [] });

    await expect(findMergeBase(repoPath, 'base1', 'head2')).resolves.toBe('fork');

    expect(vi.mocked(fetchAPI).mock.calls).toEqual(
      ['base1', 'head2'].map((sha) => [
        `/repos/alice/website/commits?sha=${sha}&limit=50` +
          '&stat=false&verification=false&files=false',
      ]),
    );
  });

  test('finds the base commit itself when the base branch hasn’t moved on', async () => {
    mockHistory({ head1: ['base'], base: ['root'], root: [] });

    await expect(findMergeBase(repoPath, 'base', 'head1')).resolves.toBe('base');
  });

  test('takes a commit compared with itself, which is read once', async () => {
    mockHistory({ base: [] });

    await expect(findMergeBase(repoPath, 'base', 'base')).resolves.toBe('base');
    expect(fetchAPI).toHaveBeenCalledTimes(1);
  });

  test('finds the latest commit of the base branch merged into the other', async () => {
    mockHistory({
      head3: ['head2'],
      head2: ['head1', 'base1'],
      base2: ['base1'],
      head1: ['fork'],
      base1: ['fork'],
      fork: [],
    });

    await expect(findMergeBase(repoPath, 'base2', 'head3')).resolves.toBe('base1');
  });

  test('reads on when the fork is further back than a page', async () => {
    mockHistory(
      {
        ...createLine('head', 3, ['fork']),
        ...createLine('base', 12, ['fork']),
        ...createLine('fork', 20, []),
        fork: ['fork20'],
      },
      5,
    );

    await expect(findMergeBase(repoPath, 'base12', 'head3')).resolves.toBe('fork');
    // Three pages from each side, without reading the history before the fork to the end
    expect(fetchAPI).toHaveBeenCalledTimes(6);
  });

  test('doesn’t settle for an earlier commit than the one merged into the base branch', async () => {
    // The branch was merged before and then went on. The merge lists its commits late, as they can
    // carry any date, so `fork` is the first commit found in common
    mockHistory(
      { head2: ['head1'], head1: ['fork'], base1: ['fork', 'side1'], fork: [], side1: ['head1'] },
      3,
    );

    await expect(findMergeBase(repoPath, 'base1', 'head2')).resolves.toBe('head1');
  });

  test('reads on to tell which of two commits in common is the latest', async () => {
    mockHistory(
      { head1: ['a', 'b'], base1: ['a', 'b'], a: ['x1'], x1: ['x2'], x2: ['b'], b: [] },
      1,
    );

    await expect(findMergeBase(repoPath, 'base1', 'head1')).resolves.toBe('a');
  });

  test('finds none when there are two', async () => {
    mockHistory({ head1: ['a', 'b'], base1: ['b', 'a'], a: ['root'], b: ['root'], root: [] });

    await expect(findMergeBase(repoPath, 'base1', 'head1')).resolves.toBeUndefined();
  });

  test('finds none when the commits have nothing in common', async () => {
    mockHistory({ head1: [], base1: [] });

    await expect(findMergeBase(repoPath, 'base1', 'head1')).resolves.toBeUndefined();
  });

  test.each([
    ['another commit is', [{ sha: 'other', parents: [] }]],
    ['nothing is', []],
  ])('throws when %s listed for a commit', async (_label, response) => {
    vi.mocked(fetchAPI).mockResolvedValue(response);

    await expect(findMergeBase(repoPath, 'base1', 'head1')).rejects.toThrow(
      'The commit could not be read.',
    );
  });
});
