import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { getMergeRequestPath } from '$lib/services/backends/git/gitlab/merge-requests';
import { fetchAPI } from '$lib/services/backends/git/shared/api';

import { fetchPullRequestCommits } from './pull-request-commits';

vi.mock('$lib/services/backends/branch-selection', () => ({ getBaseBranch: vi.fn() }));
vi.mock('$lib/services/backends/git/gitlab/merge-requests', () => ({
  getMergeRequestPath: vi.fn(),
}));
vi.mock('$lib/services/backends/git/gitlab/repository', () => ({ repository: {} }));
vi.mock('$lib/services/backends/git/shared/api', () => ({ fetchAPI: vi.fn() }));

const commit = {
  id: 'abc',
  author_name: 'cms[bot]',
  author_email: 'bot@example.com',
  message: 'Change\n\nCo-authored-by: Jane <jane@example.com>',
};

/**
 * List the commits.
 * @returns {ReturnType<typeof fetchPullRequestCommits>} Commits.
 */
const fetchCommits = () => fetchPullRequestCommits(/** @type {any} */ ({ number: 1 }));

/**
 * Mock the API.
 * @param {(page: number) => object[]} getPage Function to get the commits on a page.
 * @param {string} [targetBranch] Target branch of the merge request.
 */
const mockAPI = (getPage, targetBranch = 'main') => {
  vi.mocked(fetchAPI).mockImplementation(async (path) => {
    const page = path.match(/^\/mr\/1\/commits\?per_page=100&page=(\d+)$/)?.[1];

    return page ? getPage(Number(page)) : { sha: 'abc', target_branch: targetBranch };
  });
};

describe('gitlab/pull-request-commits', () => {
  beforeEach(() => {
    vi.mocked(getBaseBranch).mockReturnValue('main');
    vi.mocked(getMergeRequestPath).mockImplementation((number) => `/mr/${number}`);
  });

  test('lists the commits with their authors', async () => {
    mockAPI((page) => (page === 1 ? [commit] : []));

    await expect(fetchCommits()).resolves.toEqual({
      headSHA: 'abc',
      commits: [{ sha: 'abc', authorEmails: ['bot@example.com', 'jane@example.com'] }],
      complete: true,
    });
    expect(fetchAPI).toHaveBeenCalledTimes(3);
  });

  test('reads on after a page smaller than asked for', async () => {
    mockAPI((page) => (page <= 3 ? [{ ...commit, id: `c${page}` }] : []));

    const { commits, complete } = await fetchCommits();

    expect(commits.map(({ sha }) => sha)).toEqual(['c1', 'c2', 'c3']);
    expect(complete).toBe(true);
  });

  test('is incomplete for another target branch', async () => {
    mockAPI((page) => (page === 1 ? [commit] : []), 'release');

    await expect(fetchCommits()).resolves.toMatchObject({ complete: false });
  });

  test('is incomplete when the last page isn’t reached', async () => {
    mockAPI(() => [commit]);

    await expect(fetchCommits()).resolves.toMatchObject({ complete: false });
    expect(fetchAPI).toHaveBeenCalledTimes(31);
  });

  test('passes a failure on', async () => {
    vi.mocked(fetchAPI).mockRejectedValue(new Error('down'));

    await expect(fetchCommits()).rejects.toThrow('down');
  });
});
