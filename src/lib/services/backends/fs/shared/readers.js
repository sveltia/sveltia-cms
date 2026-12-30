import { readFile, readFileIfExists } from '$lib/services/backends/fs/shared/handles';
import { listFilePaths } from '$lib/services/backends/fs/shared/scan';
import { toRepoPath } from '$lib/services/backends/root-dir';

/**
 * @import { Asset } from '$lib/types/private';
 */

/**
 * Create the functions a file system backend reads and lists files with.
 * @param {() => FileSystemDirectoryHandle | undefined} getRootDirHandle Function to get the root
 * directory handle acquired during sign-in, if any.
 * @returns {{
 * fetchBlob: (asset: Asset) => Promise<Blob>,
 * fetchFileText: (path: string) => Promise<string | undefined>,
 * fetchFilePaths: () => Promise<string[]>,
 * }} Functions.
 */
export const createFileReaders = (getRootDirHandle) => ({
  /**
   * Read an asset file from the file system. An asset uploaded or moved during the session has no
   * file handle of its own, so once the object URL it was given is revoked, the file is read from
   * the disk again.
   * @param {Asset} asset Asset to be fetched.
   * @returns {Promise<Blob>} Blob.
   * @throws {Error} If the root directory handle is not available or the file doesn’t exist.
   */
  fetchBlob: async ({ path }) => {
    const rootDirHandle = getRootDirHandle();

    if (!rootDirHandle) {
      throw new Error('Root directory handle is not available');
    }

    return readFile(rootDirHandle, path);
  },
  /**
   * Read the text of a single file from the file system, e.g. the private configuration file.
   * @param {string} path File path, relative to the project’s root directory.
   * @returns {Promise<string | undefined>} File content, or `undefined` if the file doesn’t exist
   * or the root directory handle is not available.
   */
  fetchFileText: async (path) => {
    const rootDirHandle = getRootDirHandle();

    return rootDirHandle ? (await readFileIfExists(rootDirHandle, path))?.text() : undefined;
  },
  /**
   * List the paths of all the files in the repository, not only those the CMS manages.
   * @returns {Promise<string[]>} Paths from the repository root, of the files in the `root_dir` if
   * one is configured.
   * @throws {Error} If the root directory handle is not available.
   */
  fetchFilePaths: async () => {
    const rootDirHandle = getRootDirHandle();

    if (!rootDirHandle) {
      throw new Error('Root directory handle is not available');
    }

    return (await listFilePaths(rootDirHandle)).map((path) => toRepoPath(path));
  },
});
