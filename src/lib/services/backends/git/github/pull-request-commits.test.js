import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchGraphQL } from '$lib/services/backends/git/shared/api';

import { fetchPullRequestCommits } from './pull-request-commits';

vi.mock('$lib/services/backends/branch-selection', () => ({ getBaseBranch: vi.fn() }));
vi.mock('$lib/services/backends/git/github/repository', () => ({ repository: {} }));
vi.mock('$lib/services/backends/git/shared/api', () => ({ fetchGraphQL: vi.fn() }));

/**
 * Create the response to a query.
 * @param {object} [args] Arguments.
 * @param {number} [args.count] Number of commits on the page.
 * @param {number} [args.totalCount] Number of commits.
 * @param {boolean} [args.hasNextPage] Whether there is another page.
 * @param {string} [args.head] Head commit.
 * @param {string} [args.base] Base branch.
 * @returns {any} Response.
 */
const respond = ({
  count = 1,
  totalCount = count,
  hasNextPage = false,
  head = 'abc',
  base = 'main',
} = {}) => ({
  repository: {
    pullRequest: {
      baseRefName: base,
      headRefOid: head,
      commits: {
        totalCount,
        pageInfo: { hasNextPage, endCursor: 'next' },
        nodes: Array.from({ length: count }, (_, i) => ({
          commit: {
            oid: `${i}`,
            message: 'Change\n\nCo-authored-by: Jane <jane@example.com>',
            author: i ? null : { name: 'cms[bot]', email: 'bot@example.com' },
          },
        })),
      },
    },
  },
});

/**
 * List the commits.
 * @returns {ReturnType<typeof fetchPullRequestCommits>} Commits.
 */
const fetchCommits = () => fetchPullRequestCommits(/** @type {any} */ ({ number: 1 }));

describe('github/pull-request-commits', () => {
  beforeEach(() => {
    vi.mocked(getBaseBranch).mockReturnValue('main');
    vi.mocked(fetchGraphQL).mockReset();
  });

  test('lists the commits with their authors in one query', async () => {
    vi.mocked(fetchGraphQL).mockResolvedValueOnce(respond({ count: 2 }));

    await expect(fetchCommits()).resolves.toEqual({
      headSHA: 'abc',
      commits: [
        { sha: '0', authorEmails: ['bot@example.com', 'jane@example.com'] },
        { sha: '1', authorEmails: [] },
      ],
      complete: true,
    });
    expect(fetchGraphQL).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      number: 1,
      cursor: undefined,
    });
  });

  test('reads every page', async () => {
    vi.mocked(fetchGraphQL)
      .mockResolvedValueOnce(respond({ count: 100, totalCount: 101, hasNextPage: true }))
      .mockResolvedValueOnce(respond({ count: 1, totalCount: 101 }));

    await expect(fetchCommits()).resolves.toMatchObject({ headSHA: 'abc', complete: true });
    expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.any(String), {
      number: 1,
      cursor: 'next',
    });
  });

  test.each([
    ['reaches GitHub’s limit', respond({ count: 100, totalCount: 250 })],
    ['lacks some commits', respond({ count: 1, totalCount: 2 })],
    ['has more pages than listed', respond({ count: 1, totalCount: 2, hasNextPage: false })],
    ['is of another base branch', respond({ base: 'release' })],
  ])('is incomplete when the list %s', async (_label, response) => {
    vi.mocked(fetchGraphQL).mockResolvedValue(response);

    await expect(fetchCommits()).resolves.toMatchObject({ complete: false });
  });

  test('stops at the limit', async () => {
    vi.mocked(fetchGraphQL).mockResolvedValue(
      respond({ count: 100, totalCount: 400, hasNextPage: true }),
    );

    await expect(fetchCommits()).resolves.toMatchObject({ complete: false });
    expect(fetchGraphQL).toHaveBeenCalledTimes(3);
  });

  test('tells no head when the branch moves between pages', async () => {
    vi.mocked(fetchGraphQL)
      .mockResolvedValueOnce(respond({ count: 100, totalCount: 201, hasNextPage: true }))
      .mockResolvedValueOnce(
        respond({ count: 100, totalCount: 201, hasNextPage: true, head: 'def' }),
      )
      .mockResolvedValueOnce(respond({ count: 1, totalCount: 201, head: 'def' }));

    await expect(fetchCommits()).resolves.toMatchObject({ headSHA: undefined });
  });
});
