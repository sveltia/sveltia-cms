import { readFile, readFileIfExists } from '$lib/services/backends/fs/shared/handles';

/**
 * @import { Asset } from '$lib/types/private';
 */

/**
 * Create the functions a file system backend reads single files with.
 * @param {() => FileSystemDirectoryHandle | undefined} getRootDirHandle Function to get the root
 * directory handle acquired during sign-in, if any.
 * @returns {{
 * fetchBlob: (asset: Asset) => Promise<Blob>,
 * fetchFileText: (path: string) => Promise<string | undefined>,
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
});
