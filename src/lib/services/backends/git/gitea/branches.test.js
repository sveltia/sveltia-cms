import { describe, expect, test, vi } from 'vitest';

import { fetchAllPages } from '$lib/services/backends/git/gitea/api';
import { fetchBranches } from '$lib/services/backends/git/gitea/branches';

vi.mock('$lib/services/backends/git/gitea/api', () => ({ fetchAllPages: vi.fn() }));
vi.mock('$lib/services/backends/git/gitea/repository', () => ({
  repository: { owner: 'owner', repo: 'repo', branch: 'main' },
}));

describe('Gitea branches', () => {
  test('lists the names of the branches', async () => {
    vi.mocked(fetchAllPages).mockResolvedValue([{ name: 'main' }, { name: 'staging' }]);

    expect(await fetchBranches()).toEqual(['main', 'staging']);
    expect(fetchAllPages).toHaveBeenCalledWith('/repos/owner/repo/branches');
  });
});
