import { fetchAllPages } from '$lib/services/backends/git/gitea/api';
import { repository } from '$lib/services/backends/git/gitea/repository';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';

/**
 * Fetch the names of the branches of the repository.
 * @returns {Promise<string[]>} Branch names.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoListBranches
 */
export const fetchBranches = async () =>
  (await fetchAllPages(`${getRepositoryPath(repository)}/branches`)).map(({ name }) => name);
