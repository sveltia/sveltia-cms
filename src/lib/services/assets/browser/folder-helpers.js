import { getAssetKey } from '$lib/services/assets';
import { getEditedImageMetadata } from '$lib/services/assets/focal-point';
import { createDisplayBlobURL, getFolderPublicPath } from '$lib/services/assets/info';
import { getRelativePath } from '$lib/services/assets/subfolders';
import {
  getDefaultAssetFolder,
  isAssetSavedElsewhere,
} from '$lib/services/contents/fields/file/helpers';
import { getGitHash } from '$lib/services/utils/file';
import { setSourceFile } from '$lib/services/utils/media/image/source-file';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * SelectedResource,
 * } from '$lib/types/private';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Find the key of the folder map entry that offers the given folder in the dialog.
 * @param {AssetLibraryFolderMap} assetLibraryFolderMap Asset library folder map.
 * @param {AssetFolderInfo} folder Folder.
 * @returns {string | undefined} Key, e.g. `collection`, or `undefined` if the folder isn’t offered.
 */
export const findOfferedFolderKey = (assetLibraryFolderMap, folder) =>
  Object.entries(assetLibraryFolderMap).find(
    ([, entry]) => entry.enabled && entry.folder === folder,
  )?.[0];

/**
 * Get the folder a file uploaded in the dialog goes to instead of the directory being browsed. The
 * field’s default folder may have template tags, like `{{media_folder}}/{{year}}/{{month}}`, and
 * not be offered on its own, as Global Assets lists its assets; see `getAssetLibraryFolderMap()`.
 * A file uploaded at the root of Global Assets then goes to that folder, as if it was added to the
 * field, while one uploaded in a subfolder the user has opened goes there.
 * @param {object} args Arguments.
 * @param {AssetLibraryFolderMap} args.assetLibraryFolderMap Asset library folder map.
 * @param {string | undefined} args.folderKey Key of the selected repository folder in the map.
 * @param {string} [args.subfolderPath] Path of the subfolder being browsed, relative to the
 * selected folder. Empty at its root.
 * @returns {AssetFolderInfo | undefined} Folder, or `undefined` if the file goes to the directory
 * being browsed.
 */
export const getRedirectedUploadFolder = ({
  assetLibraryFolderMap,
  folderKey,
  subfolderPath = '',
}) => {
  if (folderKey !== 'global' || subfolderPath || !assetLibraryFolderMap.global?.enabled) {
    return undefined;
  }

  const folder = getDefaultAssetFolder(assetLibraryFolderMap);

  return folder?.hasTemplateTags && !findOfferedFolderKey(assetLibraryFolderMap, folder)
    ? folder
    : undefined;
};

/**
 * Get where a file uploaded in the dialog goes, and the listed assets it could replace. It goes to
 * the selected folder, in the directory being browsed, unless it’s redirected to the field’s folder
 * with template tags; see {@link getRedirectedUploadFolder}. Then only the assets in that folder
 * can clash with it. Otherwise those in the directory being browsed can, except a file pending for
 * another folder that’s only listed there.
 * @param {object} args Arguments.
 * @param {AssetFolderInfo | undefined} args.selectedFolder Selected repository folder.
 * @param {AssetFolderInfo | undefined} args.redirectedFolder Folder the file is redirected to, if
 * any.
 * @param {Asset[]} args.browsedDirAssets Assets right in the directory being browsed.
 * @param {Asset[]} args.redirectedFolderAssets Assets in the redirected folder.
 * @returns {{ folder: AssetFolderInfo | undefined, clashCandidates: Asset[] }} Folder the file is
 * saved to, and the assets that a file of the same name would replace.
 */
export const getUploadTarget = ({
  selectedFolder,
  redirectedFolder,
  browsedDirAssets,
  redirectedFolderAssets,
}) =>
  redirectedFolder
    ? { folder: redirectedFolder, clashCandidates: redirectedFolderAssets }
    : {
        folder: selectedFolder,
        clashCandidates: browsedDirAssets.filter(
          (asset) => !isAssetSavedElsewhere({ asset, folder: selectedFolder }),
        ),
      };

/**
 * Get the public paths of the folders to be picked: the selected subfolders, or the directory being
 * browsed.
 * @param {object} args Arguments.
 * @param {boolean} args.selectFolder Whether a folder is to be selected instead of files.
 * @param {boolean} args.browsingSubfolders Whether the selected folder is browsed by subfolder.
 * @param {AssetFolderInfo | undefined} args.folder Selected folder, which is always set while it’s
 * browsed by subfolder.
 * @param {string | undefined} args.basePath Path of the selected folder, which is always set while
 * it’s browsed by subfolder.
 * @param {string} args.subfolderPath Path of the directory being browsed, relative to the folder.
 * @param {string[]} args.selectedSubfolderPaths Paths of the selected subfolders.
 * @returns {string[]} Public paths. Empty unless a folder is to be picked from a folder that can be
 * browsed.
 */
export const getPickedFolderPublicPaths = ({
  selectFolder,
  browsingSubfolders,
  folder,
  basePath,
  subfolderPath,
  selectedSubfolderPaths,
}) => {
  if (!selectFolder || !browsingSubfolders) {
    return [];
  }

  const subfolderPaths = selectedSubfolderPaths.length
    ? selectedSubfolderPaths.map((path) => getRelativePath(path, /** @type {string} */ (basePath)))
    : [subfolderPath];

  return subfolderPaths.map((path) =>
    getFolderPublicPath({ folder: /** @type {AssetFolderInfo} */ (folder), subfolderPath: path }),
  );
};

/**
 * Get the resources to select once files are dropped. A file dropped more than once, or one already
 * pending upload, comes with the same asset, which is selected only once.
 * @param {{ asset: Asset, replace: boolean }[]} resources Dropped files’ assets, and whether each
 * replaces an existing asset with the same name.
 * @returns {SelectedResource[]} Resources.
 */
export const getDroppedResources = (resources) => {
  const keys = resources.map(({ asset }) => getAssetKey(asset));

  return resources.filter((_resource, index) => keys.indexOf(keys[index]) === index);
};

/**
 * Create an unsaved asset for an edited image. It’s saved the same way as the original if that has
 * been dropped in the dialog. A file that’s already in the entry draft may be used by another
 * field, so it’s left as it is, and the edited image is a copy that doesn’t replace any asset.
 * @param {object} args Arguments.
 * @param {Asset} args.asset Asset that has been edited.
 * @param {File} args.file Edited image.
 * @param {ImageEdit} args.edit What has been done to the image.
 * @param {Asset[]} args.droppedAssets Assets for the files dropped in the dialog.
 * @returns {Promise<Asset>} Asset for the edited image.
 */
export const createEditedAsset = async ({ asset, file, edit, droppedAssets }) => {
  const key = getAssetKey(asset);
  const original = droppedAssets.find((droppedAsset) => getAssetKey(droppedAsset) === key);
  // The listed asset can have another name than its file, e.g. with a `filename_template` filled.
  // The template is applied to the name of the file once inserted, so the original name is kept
  const { name } = /** @type {File} */ (asset.file);
  const editedFile = new File([file], name, { type: file.type });

  // The edited image has no Exif data
  setSourceFile(editedFile, /** @type {File} */ (asset.file));

  // E.g. the credit of a stock photo. The focal point is kept over the same spot
  const { unsavedMetadata, ...rest } = original ?? { ...asset, replace: false };
  const metadata = unsavedMetadata && getEditedImageMetadata(unsavedMetadata, edit);

  return {
    // The listed asset can have another name than the dropped file, not to clash with a saved one
    ...rest,
    ...(metadata ? { unsavedMetadata: metadata } : {}),
    file: editedFile,
    blobURL: await createDisplayBlobURL(editedFile),
    sha: await getGitHash(editedFile),
    size: editedFile.size,
  };
};

/**
 * Get the files dropped in the dialog once an unsaved image has been edited: the edited image takes
 * the place of the original, or is added if the original is in the entry draft.
 * @param {object} args Arguments.
 * @param {Asset[]} args.droppedAssets Assets for the files dropped in the dialog.
 * @param {Asset} args.asset Asset that has been edited.
 * @param {Asset} args.editedAsset Asset for the edited image.
 * @returns {Asset[]} New list of dropped files.
 */
export const getDroppedAssetsWithEdited = ({ droppedAssets, asset, editedAsset }) => {
  const key = getAssetKey(asset);
  const index = droppedAssets.findIndex((droppedAsset) => getAssetKey(droppedAsset) === key);

  return index === -1 ? [...droppedAssets, editedAsset] : droppedAssets.with(index, editedAsset);
};
