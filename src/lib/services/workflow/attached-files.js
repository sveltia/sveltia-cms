import { allAssets } from '$lib/services/assets/state';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { createFileList } from '$lib/services/backends/process';

/**
 * @import { UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Asset published along with an entry.
 * @typedef {object} AttachedFile
 * @property {string} path File path.
 * @property {boolean} replaced Whether the file replaces a published one, rather than being new.
 */

/**
 * Get the assets the pull request of the given entry adds or replaces, to be listed before it’s
 * published. The editor displays a file where the entry uses it, but it doesn’t tell that the file
 * replaces a published one, which other pages may use as well, and the board shows no file at all.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {AttachedFile[]} Files, sorted by path.
 */
export const getAttachedFiles = (entry) => {
  const { assetFiles } = createFileList(
    entry.workflow.pullRequest.files
      .filter(({ deleted }) => !deleted)
      .map(({ path }) => toFileListItem(path)),
  );

  if (!assetFiles.length) {
    return [];
  }

  const assets = new Map(allAssets.current.map((asset) => [asset.path, asset]));

  return assetFiles
    .map(({ path }) => {
      const asset = assets.get(path);

      // An asset committed to a workflow branch keeps the published one it shadows, if any
      return { path, replaced: !!(asset?.workflow ? asset.workflow.replacedAsset : asset) };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
};
