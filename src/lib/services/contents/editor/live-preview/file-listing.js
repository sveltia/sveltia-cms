import { backend } from '$lib/services/backends';
import { dataGeneration, repositoryHead } from '$lib/services/backends/git/shared/head';
import { getRootDir } from '$lib/services/backends/root-dir';
import { getStorePaths } from '$lib/services/contents/editor/live-preview/saved-files';

/**
 * The paths of all the files in the repository.
 * @typedef {object} FileListing
 * @property {string[]} paths Paths from the repository root.
 * @property {Set<string>} known Paths the stores knew at the time, to tell which have been deleted
 * since.
 * @property {boolean} complete Whether no file is left out.
 */

/** @type {{ key: string, promise: Promise<FileListing | undefined> } | undefined} */
let cache;

/**
 * List the files in the repository on the branch being worked on.
 * @returns {Promise<FileListing>} Listing.
 * @throws {Error} When the backend can’t list them.
 */
const fetchListing = async () => {
  const known = getStorePaths();
  const paths = await backend.current?.fetchFilePaths?.(repositoryHead.current || undefined);

  if (!paths) {
    throw new Error('The backend can’t list the files.');
  }

  return {
    paths: paths.filter((path) => !path.split('/').includes('.git')),
    known,
    // The files outside the root directory are left out
    complete: !getRootDir(),
  };
};

/**
 * Get the paths of all the files in the repository, which takes a request to the Git service. The
 * result is kept for the commit, or for the session where there’s none.
 * @returns {Promise<FileListing | undefined>} Listing, or `undefined` if it can’t be fetched.
 */
export const listRepositoryFiles = () => {
  const key = `${dataGeneration.current}\n${repositoryHead.current}`;

  if (cache?.key !== key) {
    const promise = fetchListing().catch((ex) => {
      // eslint-disable-next-line no-console
      console.error(ex);

      // Tried again next time, keeping a newer listing requested in the meantime
      if (cache?.key === key) {
        cache = undefined;
      }

      return undefined;
    });

    cache = { key, promise };
  }

  return cache.promise;
};
