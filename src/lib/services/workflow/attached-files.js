import {
  getAssetMetadataFileMap,
  getAssetPathFromMetadataPath,
} from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { createFileList } from '$lib/services/backends/process';

/**
 * @import { UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Asset, or the metadata of one, published along with an entry.
 * @typedef {object} AttachedFile
 * @property {string} path Path of the asset.
 * @property {boolean} replaced Whether the file replaces a published one, rather than being new.
 * @property {'added' | 'changed' | 'removed'} [details] What happens to the metadata of the asset,
 * such as its credit and alternative text, if this is about that rather than the asset itself.
 */

/**
 * Get the assets the pull request of the given entry adds or replaces, and the metadata files of
 * assets it adds, changes or removes, to be listed before it’s published. The editor displays a
 * file where the entry uses it, but it doesn’t tell that the file replaces a published one, which
 * other pages may use as well, and the board shows no file at all. Neither shows that the metadata
 * of an asset changes.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {AttachedFile[]} Files, sorted by path, each asset before its metadata.
 */
export const getAttachedFiles = (entry) => {
  const { files } = entry.workflow.pullRequest;
  const deletedPaths = new Set(files.filter(({ deleted }) => deleted).map(({ path }) => path));

  const { assetFiles, assetMetadataFiles } = createFileList(
    files.map(({ path }) => toFileListItem(path)),
  );

  const added = assetFiles.filter(({ path }) => !deletedPaths.has(path));

  if (!added.length && !assetMetadataFiles.length) {
    return [];
  }

  const assets = new Map(allAssets.current.map((asset) => [asset.path, asset]));
  const publishedMetadata = getAssetMetadataFileMap();

  return [
    ...added.map(({ path }) => {
      const asset = assets.get(path);

      // An asset committed to a workflow branch keeps the published one it shadows, if any
      return { path, replaced: !!(asset?.workflow ? asset.workflow.replacedAsset : asset) };
    }),
    ...assetMetadataFiles.map(({ path }) => {
      const replaced = publishedMetadata.has(path);

      return {
        path: getAssetPathFromMetadataPath(path),
        replaced,
        details: /** @type {AttachedFile['details']} */ (
          deletedPaths.has(path) ? 'removed' : replaced ? 'changed' : 'added'
        ),
      };
    }),
  ].sort((a, b) => a.path.localeCompare(b.path));
};
