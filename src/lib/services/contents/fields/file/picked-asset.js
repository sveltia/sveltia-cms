import { isOutsideEntryFolder } from '$lib/services/assets/entry-folder';
import { encodePublicPath, getAssetPublicURL } from '$lib/services/assets/info';
import { createPublicURL } from '$lib/services/contents/draft/save/assets';
import { getResolvedFolderPaths } from '$lib/services/contents/fields/file/helpers';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * EntryDraft,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 */

/**
 * Get what the paths below the given folder start with.
 * @param {string | undefined} folderPath Folder path, which is empty for the repository root.
 * @returns {string} Prefix.
 */
const getPathPrefix = (folderPath) => (folderPath ? `${folderPath}/` : '');

/**
 * Get the public path of an existing asset stored in an entry-relative folder, resolved with the
 * current draft content the same way as when a file added to the field is saved.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Asset} args.asset Asset.
 * @param {AssetFolderInfo} args.folder Folder.
 * @param {InternalLocaleCode} [args.locale] Locale the asset is picked for.
 * @returns {string | undefined} Public path, or `undefined` if the asset isn’t in the folder, or is
 * in a subfolder that has an asset folder of its own.
 */
const getPathInEntryRelativeFolder = ({ draft, asset, folder, locale }) => {
  const { resolvedInternalPath, resolvedPublicPath } = getResolvedFolderPaths({
    draft,
    folder,
    locale,
  });

  const prefix = getPathPrefix(resolvedInternalPath);

  // The asset may be in a subfolder that another folder stands for, whose public path then applies
  if (
    !asset.path.startsWith(prefix) ||
    !prefix.startsWith(getPathPrefix(asset.folder.internalPath))
  ) {
    return undefined;
  }

  return encodePublicPath(createPublicURL(resolvedPublicPath, asset.path.slice(prefix.length)));
};

/**
 * Check if an asset, filed under one folder, is also in a folder that isn’t entry-relative, because
 * the two are the same directory, possibly with different public paths.
 * @param {Asset} asset Asset.
 * @param {AssetFolderInfo} folder Folder.
 * @returns {boolean} Result.
 */
const isInSameDirectory = ({ folder: assetFolder }, folder) =>
  !folder.entryRelative &&
  !assetFolder.entryRelative &&
  assetFolder.internalPath === folder.internalPath;

/**
 * Get the path to be stored in a field an existing asset is picked for. An asset is filed under one
 * folder only, such as the global folder, but the field’s folder can be the same directory. The
 * `public_folder` of the field then applies, the same as if the file was uploaded to the field.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Asset} args.asset Asset.
 * @param {AssetFolderInfo} [args.folder] Folder of the field.
 * @param {InternalLocaleCode} [args.locale] Locale the asset is picked for.
 * @returns {string | undefined} Path, or `undefined` if it cannot be determined.
 * @see https://github.com/sveltia/sveltia-cms/issues/1239
 */
export const getPickedAssetPath = ({ draft, asset, folder, locale }) => {
  // An asset filed under an entry-relative folder already has a path relative to the entry, unless
  // the field’s folder is outside the one holding the entry
  const path =
    folder?.entryRelative && (!asset.folder.entryRelative || isOutsideEntryFolder(folder))
      ? getPathInEntryRelativeFolder({ draft, asset, folder, locale })
      : undefined;

  return (
    path ??
    getAssetPublicURL(asset, {
      pathOnly: true,
      allowSpecial: true,
      entry: draft.originalEntry,
      locale,
      ...(folder && isInSameDirectory(asset, folder) ? { folder } : {}),
    })
  );
};
