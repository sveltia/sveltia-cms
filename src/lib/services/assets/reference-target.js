import { getAssetFolderBasePath, isOutsideEntryFolder } from '$lib/services/assets/entry-folder';
import { allAssetFolders, getAssetFoldersByPath } from '$lib/services/assets/folders';
import { getAssetPublicURL } from '$lib/services/assets/info';
import { getCollection } from '$lib/services/contents/collection';
import { memoizeOnSource } from '$lib/services/utils/cache';
import { createPath, getDirPrefix, resolvePath } from '$lib/services/utils/file';

/**
 * @import { Asset, AssetFolderInfo } from '$lib/types/private';
 * @import { AssetReferenceTarget } from '$lib/services/assets/reference-matcher';
 */

/**
 * Regular expression matching a public path or URL that refers to one file only: one starting with
 * `/` or `@`, or a URL with a scheme.
 */
const ABSOLUTE_URL_REGEX = /^(?:[/@]|[a-z][\d+.a-z-]*:\/\/)/i;

/**
 * Get what the paths below each entry-relative folder outside the entry’s, like `../media/images`,
 * start with, where the folder is the same for every entry of the collection, e.g.
 * `src/content/media/images/` for a collection in `src/content/artworks`. With the
 * `multiple_root_folders` i18n structure, each locale’s entries are below a folder of their own, so
 * the folder is resolved for each locale. A folder that depends on the entry, like `../{{slug}}`,
 * or that has no collection to be relative to, is left out.
 * @type {() => string[]}
 */
const getOutsideFolderPrefixes = memoizeOnSource(
  () => allAssetFolders.current,
  (folders) => [
    // The same folder for every locale is listed once
    ...new Set(
      /** @type {AssetFolderInfo[]} */ (folders)
        .filter((folder) => folder.collectionName !== undefined && isOutsideEntryFolder(folder))
        .flatMap((folder) =>
          (
            getCollection(/** @type {string} */ (folder.collectionName))?._i18n.allLocales ?? []
          ).map((locale) =>
            resolvePath(
              createPath([getAssetFolderBasePath({ folder, locale }), folder.internalSubPath]),
            ),
          ),
        )
        .filter((path) => !!path && !path.includes('{{') && !/^\.\.(?:\/|$)/.test(path))
        .map(getDirPrefix),
    ),
  ],
);

/**
 * Check if a field value relative to an entry, or to a media folder, can refer to the given asset
 * through a folder other than its own: one with a relative public path, or an entry-relative folder
 * outside the entry’s, like `../media/images`, at the same place in the repository.
 * @param {Asset} asset Asset.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/1239
 */
const hasRelativeReferences = (asset) =>
  getAssetFoldersByPath(asset.path).some(
    ({ publicPath }) => publicPath !== undefined && !ABSOLUTE_URL_REGEX.test(publicPath),
  ) || getOutsideFolderPrefixes().some((prefix) => asset.path.startsWith(prefix));

/**
 * Get what the references to the given asset are matched by: the public path of an asset that has
 * one, in the form it’s stored in a field value, or else the asset itself, as in an entry-relative
 * folder, where a value like `images/photo.jpg` refers to a different file in each entry’s folder,
 * so only a value resolving to the asset refers to it. The same goes for a relative public path, as
 * with an empty `public_folder`, which stores a bare path relative to the media folder, e.g.
 * `photo.jpg`, or one starting with `.`: another collection’s media folder can hold a different
 * file stored as the same value. A path starting with `/` or `@`, or a URL, refers to one file
 * only, unless another folder at the same place, such as a field’s, stores a relative path to the
 * asset as well. The asset is matched without being loaded, unlike by its blob URL.
 * @param {Asset} asset Asset.
 * @returns {AssetReferenceTarget} Target. The URL is not stripped of the site’s base URL, see
 * `getComparableAssetURL()`.
 */
export const getAssetReferenceTarget = (asset) => {
  const url = asset.folder.entryRelative
    ? undefined
    : getAssetPublicURL(asset, { allowSpecial: true, pathOnly: true });

  return url === undefined || !ABSOLUTE_URL_REGEX.test(url) || hasRelativeReferences(asset)
    ? { asset }
    : { url };
};
