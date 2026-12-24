import { stripSlashes } from '@sveltia/utils/string';

import { allAssetFolders } from '$lib/services/assets/folders';
import { ASSET_METADATA_DIR } from '$lib/services/assets/metadata';
import { allEntryFolders } from '$lib/services/contents';
import { ENTRY_TEMPLATES_DIR } from '$lib/services/contents/templates';

/**
 * The parts of the repository the CMS manages: the folders holding entries and assets, and the
 * files of file collections. Paths are relative to the configured root directory.
 * @typedef {object} ManagedPaths
 * @property {string[]} dirs Folders to list recursively. None of them is inside another.
 * @property {string[]} files Files outside those folders.
 */

/**
 * Get the part of the given path before its first template tag, such as `{{locale}}`, which is
 * the folder all the paths it stands for share.
 * @param {string} path Path, possibly with template tags.
 * @returns {string} Static part of the path, without a trailing slash. Empty if the path starts
 * with a tag.
 */
const getStaticPrefix = (path) => {
  const segments = path.split('/');
  const index = segments.findIndex((segment) => segment.includes('{{'));

  return (index === -1 ? segments : segments.slice(0, index)).join('/');
};

/**
 * Check whether the given path is the given folder or inside it.
 * @param {string} path Path.
 * @param {string} dir Folder path.
 * @returns {boolean} Result.
 */
const isWithin = (path, dir) => path === dir || path.startsWith(`${dir}/`);

/**
 * Collect the paths of the files and folders the CMS manages, as the collections and the asset
 * folders configure them, along with the folder holding the asset metadata if there’s an asset
 * folder, and the one holding the entry templates if there’s an entry collection. The paths are not
 * normalized and may have template tags.
 * @returns {{ filePaths: string[], folderPaths: string[] }} Paths of the files of file
 * collections, and of the folders holding entries and assets.
 */
export const collectConfiguredPaths = () => {
  /** @type {string[]} */
  const filePaths = [];
  /** @type {string[]} */
  const folderPaths = [];

  allEntryFolders.current.forEach(({ filePathMap, folderPathMap }) => {
    if (filePathMap) {
      filePaths.push(...Object.values(filePathMap));
    } else {
      folderPaths.push(...Object.values(folderPathMap ?? {}));
    }
  });

  const assetFolderPaths = allAssetFolders.current
    .map(({ internalPath }) => internalPath)
    // The All Assets folder has no path of its own
    .filter((internalPath) => internalPath !== undefined);

  folderPaths.push(...assetFolderPaths);

  // The asset metadata is only of use with an asset folder
  if (assetFolderPaths.length) {
    folderPaths.push(ASSET_METADATA_DIR);
  }

  // Only entry collections can have entry templates, including those storing all the entries in one
  // file. Unlike those, a file of a file collection has a name
  if (allEntryFolders.current.some(({ fileName }) => fileName === undefined)) {
    folderPaths.push(ENTRY_TEMPLATES_DIR);
  }

  return { filePaths, folderPaths };
};

/**
 * Work out which parts of the repository hold what the CMS manages, so a backend that lists files
 * a page at a time can list just those rather than the whole repository. Everything else, such as
 * the site’s templates, source code or dependencies, is left out of the file list anyway. This is
 * what the local backend scans as well.
 * @returns {ManagedPaths | undefined} Folders and files to list, or `undefined` if one of the
 * folders is the root directory itself, in which case the whole of it has to be listed.
 */
export const getManagedPaths = () => {
  const { filePaths: configuredFilePaths, folderPaths } = collectConfiguredPaths();
  // A file path with a template tag left in it stands for files in more than one folder
  const filePaths = configuredFilePaths.filter((path) => !path.includes('{{'));
  const dirPaths = [...configuredFilePaths.filter((path) => path.includes('{{')), ...folderPaths];
  const prefixes = dirPaths.map((path) => getStaticPrefix(stripSlashes(path)));

  if (prefixes.some((prefix) => !prefix)) {
    return undefined;
  }

  const dirs = [...new Set(prefixes)]
    // A folder outside the root directory isn’t listed, as its files are dropped from the list
    .filter((prefix) => !prefix.startsWith('../'))
    .sort()
    // Sorted, a folder comes right before the ones inside it, which are listed along with it
    .filter((prefix, index, list) => !list.slice(0, index).some((dir) => isWithin(prefix, dir)));

  const files = [...new Set(filePaths.map((path) => stripSlashes(path)))].filter(
    (path) => !path.startsWith('../') && !dirs.some((dir) => isWithin(path, dir)),
  );

  return { dirs, files };
};
