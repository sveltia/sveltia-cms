import { BRANCHES_PER_PAGE, fetchBranchPages } from '$lib/services/backends/branch-list';
import { getProjectId } from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';

/**
 * Fetch the names of the branches of the project.
 * @returns {Promise<string[]>} Branch names.
 * @see https://docs.gitlab.com/api/branches/#list-repository-branches
 */
export const fetchBranches = async () =>
  fetchBranchPages(async (page) => {
    const branches = /** @type {{ name: string }[]} */ (
      await fetchAPI(
        `/projects/${getProjectId()}/repository/branches` +
          `?per_page=${BRANCHES_PER_PAGE}&page=${page}`,
      )
    );

    return branches.map(({ name }) => name);
  });
