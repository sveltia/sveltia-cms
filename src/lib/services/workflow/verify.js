import { isAssetMetadataPath } from '$lib/services/assets/metadata';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { createFileList } from '$lib/services/backends/process';
import { isSuitableAsset } from '$lib/services/workflow/publishable-assets';

/**
 * @import { WorkflowFile } from '$lib/types/private';
 */

/**
 * Classify the given path the way the file list is built on load.
 * @param {string} path File path.
 * @returns {{ type: 'entry', collectionName: string } | { type: 'asset' } | { type:
 * 'assetMetadata' } | undefined} Entry file with the collection it belongs to, asset file, asset
 * metadata file, or `undefined` for anything else, including Git config files, which the CMS never
 * commits to a workflow branch.
 */
export const classifyPath = (path) => {
  if (isAssetMetadataPath(path)) {
    return { type: 'assetMetadata' };
  }

  const { entryFiles, assetFiles } = createFileList([toFileListItem(path)]);

  if (entryFiles.length) {
    return { type: 'entry', collectionName: entryFiles[0].folder.collectionName };
  }

  if (assetFiles.length) {
    return { type: 'asset' };
  }

  return undefined;
};

/**
 * Get those of the asset files a pull request adds or changes that aren’t plain media, documents or
 * archives, such as an SVG image or an HTML page, which can run a script on the site or be read by
 * its build. Whoever publishes a change set or an asset pull request is warned about them, as their
 * names alone don’t tell that.
 * @param {WorkflowFile[]} files Files of the pull request.
 * @returns {string[]} Paths.
 */
export const getActiveFilePaths = (files) =>
  files
    .filter(
      ({ path, deleted }) =>
        !deleted &&
        classifyPath(path)?.type === 'asset' &&
        // A File field takes every ordinary download unless its `accept` option says otherwise
        !isSuitableAsset({ name: 'file', widget: 'file' }, path),
    )
    .map(({ path }) => path);
