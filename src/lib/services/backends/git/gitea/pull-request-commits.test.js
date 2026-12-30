import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchPages } from '$lib/services/backends/git/gitea/api';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { getPullRequestPath } from '$lib/services/backends/git/shared/repository';

import { fetchPullRequestCommits } from './pull-request-commits';

vi.mock('$lib/services/backends/branch-selection', () => ({ getBaseBranch: vi.fn() }));
vi.mock('$lib/services/backends/git/gitea/api', () => ({ fetchPages: vi.fn() }));
vi.mock('$lib/services/backends/git/gitea/repository', () => ({ repository: {} }));
vi.mock('$lib/services/backends/git/shared/api', () => ({ fetchAPI: vi.fn() }));
vi.mock('$lib/services/backends/git/shared/repository', () => ({ getPullRequestPath: vi.fn() }));

/**
 * List the commits.
 * @returns {ReturnType<typeof fetchPullRequestCommits>} Commits.
 */
const fetchCommits = () => fetchPullRequestCommits(/** @type {any} */ ({ number: 1 }));

const items = [
  {
    sha: 'abc',
    commit: {
      author: { name: 'cms[bot]', email: 'bot@example.com' },
      message: 'Change\n\nCo-authored-by: Jane <jane@example.com>',
    },
  },
  { sha: 'def' },
];

describe('gitea/pull-request-commits', () => {
  beforeEach(() => {
    vi.mocked(getBaseBranch).mockReturnValue('main');
    vi.mocked(getPullRequestPath).mockImplementation((_repository, number) => `/pulls/${number}`);
    vi.mocked(fetchAPI).mockResolvedValue({ head: { sha: 'abc' }, base: { ref: 'main' } });
    vi.mocked(fetchPages).mockResolvedValue({ items, complete: true });
  });

  test('lists the commits with their authors', async () => {
    await expect(fetchCommits()).resolves.toEqual({
      headSHA: 'abc',
      commits: [
        { sha: 'abc', authorEmails: ['bot@example.com', 'jane@example.com'] },
        { sha: 'def', authorEmails: [] },
      ],
      complete: true,
    });
    expect(fetchPages).toHaveBeenCalledExactlyOnceWith(
      '/pulls/1/commits?verification=false&files=false',
    );
  });

  test.each([
    ['another base branch', { base: { ref: 'release' } }, true],
    ['a list cut short', { base: { ref: 'main' } }, false],
  ])('is incomplete for %s', async (_label, item, complete) => {
    vi.mocked(fetchAPI).mockResolvedValue(item);
    vi.mocked(fetchPages).mockResolvedValue({ items, complete });

    await expect(fetchCommits()).resolves.toMatchObject({ headSHA: undefined, complete: false });
  });
});
