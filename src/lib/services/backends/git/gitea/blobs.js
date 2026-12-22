import { getWorkflowRepository } from '$lib/services/backends/git/gitea/fork';
import { repository } from '$lib/services/backends/git/gitea/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';
import { resolveWorkingRepository } from '$lib/services/backends/git/shared/working-repository';
import { encodePathSegments } from '$lib/services/utils/url';

/**
 * @import { RepositoryPath } from '$lib/types/private';
 */

/**
 * Get the API path to read the raw content of a repository file.
 * @param {object} args Arguments.
 * @param {string} args.owner Repository owner.
 * @param {string} args.repo Repository name.
 * @param {string} args.path File path.
 * @param {string} args.ref Branch name or commit SHA to read the file at.
 * @returns {string} API path.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetRawFile
 */
export const getRawFilePath = ({ owner, repo, path, ref }) =>
  `${getRepositoryPath({ owner, repo })}/raw/${encodePathSegments(path)}` +
  `?ref=${encodeURIComponent(ref)}`;

/**
 * Request the text content of a single file with the raw endpoint.
 * @param {object} args Arguments.
 * @param {string} args.owner Repository owner.
 * @param {string} args.repo Repository name.
 * @param {string} args.path File path.
 * @param {string} args.ref Branch name or commit SHA to read the file at.
 * @returns {Promise<string>} File content.
 */
export const requestRawFile = async ({ owner, repo, path, ref }) =>
  /** @type {Promise<string>} */ (
    fetchAPI(getRawFilePath({ owner, repo, path, ref }), { responseType: 'text' })
  );

/**
 * Fetch the text content of a single file with the raw endpoint, which returns it in full. The bulk
 * endpoints leave the content of an oversized blob empty, and keeping that would wipe the file the
 * next time the entry is saved.
 * @param {string} path File path.
 * @param {string} [ref] Workflow branch to read the file from. Default: the branch configured in
 * the site configuration. A workflow branch lives in the contributor’s fork with Open Authoring,
 * so that’s where a file on one is read from.
 * @param {RepositoryPath} [repoPath] Repository to read a file on a workflow branch from, if it
 * isn’t the one the workflow branches live in, such as the fork of a contributor whose pull request
 * a maintainer reviews.
 * @returns {Promise<string>} File content.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetRawFile
 * @see https://github.com/go-gitea/gitea/issues/14432
 */
export const fetchRawFile = async (path, ref, repoPath = getWorkflowRepository()) => {
  // A workflow branch lives in the contributor’s fork with Open Authoring, so that’s where a file
  // on one is read from
  const { owner, repo } = ref ? repoPath : resolveWorkingRepository(repository);
  const { branch = '' } = repository;

  return requestRawFile({ owner, repo, path, ref: ref ?? branch });
};
