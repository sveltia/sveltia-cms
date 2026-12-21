import { describe, expect, test, vi } from 'vitest';

import { fetchBranches } from '$lib/services/backends/git/gitlab/branches';
import { fetchAPI } from '$lib/services/backends/git/shared/api';

vi.mock('$lib/services/backends/git/gitlab/repository', () => ({
  /**
   * Get the project ID.
   * @returns {string} URL-encoded project path.
   */
  getProjectId: () => 'group%2Fproject',
}));
vi.mock('$lib/services/backends/git/shared/api');

describe('GitLab branches', () => {
  test('lists the names of the branches', async () => {
    vi.mocked(fetchAPI).mockResolvedValue([{ name: 'main' }, { name: 'staging' }]);

    expect(await fetchBranches()).toEqual(['main', 'staging']);
    expect(fetchAPI).toHaveBeenCalledWith(
      '/projects/group%2Fproject/repository/branches?per_page=100&page=1',
    );
  });
});
