import { describe, expect, test, vi } from 'vitest';

import { fetchBranches } from '$lib/services/backends/git/github/branches';
import { fetchAPI } from '$lib/services/backends/git/shared/api';

vi.mock('$lib/services/backends/git/github/repository', () => ({
  repository: { owner: 'owner', repo: 'repo', branch: 'main' },
}));
vi.mock('$lib/services/backends/git/shared/api');

describe('GitHub branches', () => {
  test('lists the names of the branches', async () => {
    vi.mocked(fetchAPI).mockResolvedValue([{ name: 'main' }, { name: 'staging' }]);

    expect(await fetchBranches()).toEqual(['main', 'staging']);
    expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/branches?per_page=100&page=1');
  });

  test('reads another page when the first is full', async () => {
    const full = Array.from({ length: 100 }, (_, index) => ({ name: `b${index}` }));

    vi.mocked(fetchAPI)
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce([{ name: 'last' }]);

    const names = await fetchBranches();

    expect(names).toHaveLength(101);
    expect(names.at(-1)).toBe('last');
    expect(fetchAPI).toHaveBeenLastCalledWith('/repos/owner/repo/branches?per_page=100&page=2');
  });
});
