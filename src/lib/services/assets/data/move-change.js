import { getAssetBlob } from '$lib/services/assets/info';
import { backend } from '$lib/services/backends';
import { readBlobAsFile } from '$lib/services/utils/file';
import { FILE_READ_CONCURRENCY, mapConcurrently } from '$lib/services/utils/scheduling';

/**
 * @import { Asset, FileChange } from '$lib/types/private';
 */

/**
 * Create the file change that moves the given asset to another path. The change comes without data
 * on a backend that doesn’t need the bytes, in which case the file keeps its blob SHA.
 * @param {Asset} asset Asset to move.
 * @param {string} path New path.
 * @param {string} [name] File name at the new path. Default: the asset’s current name.
 * @returns {Promise<FileChange>} Change.
 */
export const createAssetMoveChange = async (asset, path, name = asset.name) => {
  /** @type {FileChange} */
  const change = { action: 'move', path, previousPath: asset.path, previousSha: asset.sha };

  // A backend that moves a file by its path alone, like GitLab, keeps the existing blob, so the
  // bytes would only be downloaded for nothing. The others need them: the local backends write the
  // copy, GitHub’s GraphQL API only adds files with their content, and Gitea/Forgejo send the
  // content along with a move
  if (backend.current?.movesFilesWithoutData) {
    return change;
  }

  const blob = asset.file ?? (await getAssetBlob(asset));

  // The file about to be moved away can’t be read afterwards, to write the copy or to hash it
  return { ...change, data: await readBlobAsFile(blob, name) };
};

/**
 * Create the file changes that move the given assets, reading a few of them at a time.
 * @param {{ asset: Asset, path: string, name?: string }[]} moves Assets to move, each with its new
 * path and file name. The name defaults to the asset’s current one.
 * @returns {Promise<FileChange[]>} Changes, in the same order.
 */
export const createAssetMoveChanges = (moves) =>
  mapConcurrently(moves, ({ asset, path, name }) => createAssetMoveChange(asset, path, name), {
    concurrency: FILE_READ_CONCURRENCY,
  });
