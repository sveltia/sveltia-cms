import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';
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
 * Request the content of a single file with the raw endpoint as a blob, whose bytes are kept as
 * they are, e.g. to tell its SHA. The endpoint returns the file in full, while the others leave the
 * content of an oversized one empty, and keeping that would wipe the file the next time the entry
 * is saved.
 * @param {object} args Arguments.
 * @param {string} args.owner Repository owner.
 * @param {string} args.repo Repository name.
 * @param {string} args.path File path.
 * @param {string} args.ref Branch name or commit SHA to read the file at.
 * @returns {Promise<Blob>} File content.
 * @see https://github.com/go-gitea/gitea/issues/14432
 */
export const requestRawBlob = async ({ owner, repo, path, ref }) =>
  /** @type {Promise<Blob>} */ (
    fetchAPI(getRawFilePath({ owner, repo, path, ref }), { responseType: 'blob' })
  );

/**
 * Fetch the text content of a blob by its SHA, which can’t be mistaken for the name of a tag or
 * branch.
 * @param {string} sha Blob SHA.
 * @param {RepositoryPath} repoPath Repository holding the blob.
 * @returns {Promise<string>} File content.
 * @throws {Error} When the instance leaves out the content, as the blob is too large.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/GetBlob
 */
export const fetchBlobText = async (sha, repoPath) => {
  const { content, size } = /** @type {{ content?: string | null, size: number }} */ (
    await fetchAPI(`${getRepositoryPath(repoPath)}/git/blobs/${sha}`)
  );

  if (!content && size) {
    throw new Error('The file is too large to read.');
  }

  return new TextDecoder().decode(Uint8Array.fromBase64(content ?? ''));
};
