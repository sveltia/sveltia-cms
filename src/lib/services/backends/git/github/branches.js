import { BRANCHES_PER_PAGE, fetchBranchPages } from '$lib/services/backends/branch-list';
import { repository } from '$lib/services/backends/git/github/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';

/**
 * Fetch the names of the branches of the repository.
 * @returns {Promise<string[]>} Branch names.
 * @see https://docs.github.com/en/rest/branches/branches#list-branches
 */
export const fetchBranches = async () =>
  fetchBranchPages(async (page) => {
    const branches = /** @type {{ name: string }[]} */ (
      await fetchAPI(
        `${getRepositoryPath(repository)}/branches?per_page=${BRANCHES_PER_PAGE}&page=${page}`,
      )
    );

    return branches.map(({ name }) => name);
  });
