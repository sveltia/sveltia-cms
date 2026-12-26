import { isURL } from '@sveltia/utils/string';

import { isAssetInFolder } from '$lib/services/assets';
import {
  getExistingEntryAssetFolderPath,
  isOutsideEntryFolder,
} from '$lib/services/assets/entry-folder';
import { fillInternalPathTemplate } from '$lib/services/assets/entry-relative';
import { formatFileName } from '$lib/services/assets/file-name';
import { hasFixedPath } from '$lib/services/assets/fixed-path';
import { allAssetFolders, getAssetFolder, globalAssetFolder } from '$lib/services/assets/folders';
import { getPendingFileName } from '$lib/services/assets/name';
import { allAssets } from '$lib/services/assets/state';
import { TEMPLATE_TAG_REPLACE_REGEX } from '$lib/services/common/template/constants';
import { hasTemplateTags } from '$lib/services/common/template/tags';
import { createPublicURL, getAssetFolderPaths } from '$lib/services/contents/draft/save/assets';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import {
  getDefaultMediaLibraryOptions,
  isAcceptedFile,
} from '$lib/services/integrations/media-libraries/default';
import { getOrCreate } from '$lib/services/utils/cache';
import { createPath, getDirName } from '$lib/services/utils/file';
import { decodeURISafely } from '$lib/services/utils/url';
import { getAssetReview, isAwaitingReview } from '$lib/services/workflow/asset-branch';
import { parseForkBranchName } from '$lib/services/workflow/forks';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * Entry,
 * EntryDraft,
 * InternalLocaleCode,
 * MediaFieldLocation,
 * MediaLibraryAssetKind,
 * } from '$lib/types/private';
 * @import { MediaField } from '$lib/types/public';
 * @import { ResolvedAssetFolderPaths } from '$lib/services/contents/draft/save/assets';
 */

/**
 * Regular expression to match empty path segments, which are left when a template tag in a public
 * path cannot be resolved, typically because a field used in the entry slug is still empty.
 * @type {RegExp}
 */
const EMPTY_PATH_SEGMENT_REGEX = /(?<=.)\/(?=\/|$)/g;

/**
 * Check if a given path is in the target folder or its subfolders.
 * @param {object} args Arguments.
 * @param {string} args.path Path to check.
 * @param {string | undefined} args.folderPath Target folder path.
 * @returns {boolean} `true` if the path is in the target folder.
 */
const isInTargetFolder = ({ path, folderPath }) =>
  folderPath !== undefined &&
  // An empty path is the repository root, which holds every other path
  (folderPath === '' ||
    path === folderPath ||
    // Handle the case where the target folder is a template with an unresolved placeholder
    `${path}/-` === folderPath ||
    path.startsWith(`${folderPath}/`));

/**
 * Check if a folder is stored below another folder, so the latter lists its assets.
 * @param {AssetFolderInfo} folder Folder.
 * @param {AssetFolderInfo | undefined} parentFolder Possible parent folder.
 * @returns {boolean} Result.
 */
const isBelowFolder = ({ internalPath = '' }, parentFolder) =>
  isInTargetFolder({ path: internalPath, folderPath: parentFolder?.internalPath });

/**
 * Get the default library folder map for a File/Image field. Entry Assets is offered for an
 * entry-relative folder, which holds the assets of the entry alone. A folder with template tags,
 * like `{{media_folder}}/{{year}}/{{month}}`, resolves to a folder shared with other entries, which
 * is usually empty for a new entry, so its assets are browsed in Global Assets instead if it’s
 * stored below the global folder and Global Assets is offered; new files still go there, see
 * {@link getDefaultAssetFolder}. The folders left out by the `folders` option of the default media
 * library are not in the map at all, so files are neither picked from nor uploaded to them.
 * @param {MediaFieldLocation} location Where the field is.
 * @param {object} [options] Options.
 * @param {boolean} [options.allFolders] Whether to include the folders left out by the `folders`
 * option, which only limits what the user can pick, not where an existing reference resolves.
 * @returns {AssetLibraryFolderMap} Default asset library folder map.
 */
export const getAssetLibraryFolderMap = (
  { collectionName, fileName, componentName, typedKeyPath, isIndexFile, fieldConfig },
  { allFolders = false } = {},
) => {
  /** @type {string[] | undefined} */
  const offeredKeys = allFolders
    ? undefined
    : getDefaultMediaLibraryOptions({ fieldConfig: /** @type {MediaField} */ (fieldConfig) }).config
        .folders;

  /**
   * Check if a folder is offered by the field.
   * @param {string} key Key of the folder in the map.
   * @returns {boolean} Result.
   */
  const isOffered = (key) => !offeredKeys || offeredKeys.includes(key);

  const fieldAssetFolder = getAssetFolder({
    collectionName,
    fileName,
    componentName,
    typedKeyPath,
    isIndexFile,
  });

  const fileAssetFolder = fileName ? getAssetFolder({ collectionName, fileName }) : undefined;
  const collectionAssetFolder = getAssetFolder({ collectionName });
  const entryAssetFolder = fileAssetFolder ?? collectionAssetFolder;
  const globalFolder = globalAssetFolder.current;

  /** @type {AssetLibraryFolderMap} */
  const map = {
    field: {
      folder: fieldAssetFolder,
      enabled: fieldAssetFolder !== undefined,
    },
    entry: {
      folder: entryAssetFolder,
      enabled:
        !!entryAssetFolder &&
        (entryAssetFolder.entryRelative ||
          // A folder with template tags is browsed on its own if Global Assets doesn’t list it
          (entryAssetFolder.hasTemplateTags &&
            !(isOffered('global') && isBelowFolder(entryAssetFolder, globalFolder)))),
    },
    file: {
      folder: fileAssetFolder,
      enabled: hasFixedPath(fileAssetFolder),
    },
    collection: {
      folder: collectionAssetFolder,
      enabled: hasFixedPath(collectionAssetFolder),
    },
    global: {
      folder: globalFolder,
      enabled: globalFolder !== undefined,
    },
  };

  // Add asset collection folders
  allAssetFolders.current.forEach((folder) => {
    if (folder.isAssetCollection && folder.collectionName) {
      map[folder.collectionName] = { folder, enabled: true };
    }
  });

  return Object.fromEntries(Object.entries(map).filter(([key]) => isOffered(key)));
};

/**
 * Get the default asset library folder for a File/Image field, which a file added to the field is
 * uploaded to. It’s the first folder enabled in the map, except that a collection or file folder
 * with template tags, like `{{media_folder}}/{{year}}/{{month}}`, comes before Global Assets: it
 * isn’t offered in the asset browser, but it’s still where the new files go.
 * @param {AssetLibraryFolderMap} folderMap Asset library folder map.
 * @returns {AssetFolderInfo | undefined} Default asset library folder, or `undefined` if no folder
 * is enabled, which happens when no internal `media_folder` is configured and only an external
 * media library like Cloudinary is used.
 */
export const getDefaultAssetFolder = (folderMap) => {
  const { field, entry } = folderMap;

  if (!field?.enabled && entry?.folder?.hasTemplateTags) {
    return entry.folder;
  }

  return Object.values(folderMap).find(({ enabled }) => enabled)?.folder;
};

/**
 * Get the folder the field editor puts a newly picked file in: the default asset library folder of
 * a File/Image field, so a copy of a file ends up in the same place. It’s one of the folders the
 * field offers.
 * @param {MediaFieldLocation} location Where the field is.
 * @returns {AssetFolderInfo | undefined} Folder, or `undefined` if there is no internal folder.
 */
export const getFieldAssetFolder = (location) =>
  getDefaultAssetFolder(getAssetLibraryFolderMap(location));

/**
 * Get the folder the field’s relative references resolve against, which is where the field editor
 * would put a newly picked file if the `folders` media library option didn’t limit the folders
 * offered. An existing reference may predate the option, so it still points there.
 * @param {MediaFieldLocation} location Where the field is.
 * @returns {AssetFolderInfo | undefined} Folder, or `undefined` if there is no internal folder.
 */
export const getFieldReferenceFolder = (location) =>
  getDefaultAssetFolder(getAssetLibraryFolderMap(location, { allFolders: true }));

/**
 * Get the internal and public paths of an asset folder, resolved with the current draft content the
 * same way as when a file added to the field is saved.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {AssetFolderInfo} args.folder Folder.
 * @param {InternalLocaleCode} [args.locale] Locale being edited. Default: the default locale.
 * @returns {ResolvedAssetFolderPaths} Paths.
 */
export const getResolvedFolderPaths = ({ draft, folder, locale }) => {
  const { defaultLocaleSlug, localizedSlugs } = getSlugs({ draft });
  const slug = locale ? localizedSlugs?.[locale] : undefined;

  return getAssetFolderPaths({ draft, locale, slug, defaultLocaleSlug, folder });
};

/**
 * Get the path of an entry-relative folder outside the entry’s, like `../media/images`, resolved
 * with the current draft content. Such a folder is shared with other entries, so it’s known even
 * if the entry has not been saved yet.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {AssetFolderInfo} args.folder Folder.
 * @param {InternalLocaleCode} [args.locale] Locale being edited. Default: the default locale.
 * @returns {string | undefined} Folder path, or `undefined` if the folder isn’t outside the
 * entry’s.
 */
export const getOutsideEntryFolderPath = ({ draft, folder, locale }) =>
  isOutsideEntryFolder(folder)
    ? getResolvedFolderPaths({ draft, folder, locale }).resolvedInternalPath
    : undefined;

/**
 * Get the target folder path for a File/Image field.
 * @param {object} args Arguments.
 * @param {EntryDraft | null} [args.draft] Entry draft, which tells where a folder outside the
 * entry’s, e.g. `../media/images`, is even if the entry has not been saved yet.
 * @param {Entry | undefined} args.entry Original entry.
 * @param {AssetFolderInfo | undefined} args.folder Selected folder.
 * @param {InternalLocaleCode} [args.locale] Locale being edited. With the `multiple_folders` or
 * `multiple_root_folders` i18n structure, each locale’s entry file has a folder of its own, which
 * an entry-relative asset is stored beside. Default: the default locale.
 * @returns {string | undefined} Target folder path.
 */
export const getTargetFolderPath = ({ draft, entry, folder, locale }) => {
  const { collectionName, entryRelative, internalPath, internalSubPath } = folder ?? {};

  if (!entryRelative) {
    if (internalPath === undefined) {
      return undefined;
    }

    return (
      fillInternalPathTemplate({ internalPath, collectionName, entry, locale }) ??
      // Replace the tags with a placeholder because the complete path is not determined until the
      // entry is saved
      internalPath.replaceAll(TEMPLATE_TAG_REPLACE_REGEX, '-')
    );
  }

  const outsidePath =
    draft && folder ? getOutsideEntryFolderPath({ draft, folder, locale }) : undefined;

  if (outsidePath !== undefined) {
    return outsidePath;
  }

  // A non-empty `internalSubPath` means the field has its own `media_folder` subfolder (e.g.
  // `media_folder: "images1"`). Append it so that only assets in that specific subfolder are shown,
  // not assets from sibling field folders (e.g. `images2`).
  const subPath = internalSubPath || undefined;

  // The folder the entry’s relative assets are saved to, which is the folder the entry occupies if
  // it has one of its own, e.g. `content/posts/2025/06/hello` for `content/posts/2025/06/hello.md`
  // with a `{{year}}/{{month}}/{{slug}}` path option
  if (entry) {
    return createPath([
      getExistingEntryAssetFolderPath({ entry, locale, collectionName }),
      subPath,
    ]);
  }

  // Append a placeholder because the complete path is not determined until the entry is saved
  return subPath ? `${internalPath}/${subPath}/-` : `${internalPath}/-`;
};

/**
 * Get the name a file that has not been saved to the repository yet will be saved with, before
 * it’s made unique in the target folder. It’s filled with the current draft content if the
 * `filename_template` media library option applies to the file.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft holding the file.
 * @param {string} args.blobURL Blob URL of the file, which is the current field value.
 * @returns {string | undefined} File name, or `undefined` if the draft doesn’t hold the file.
 */
export const getUnsavedFileName = ({ draft, blobURL }) => {
  const item = draft.files[blobURL];

  if (!item) {
    return undefined;
  }

  return getPendingFileName({
    draft,
    item,
    defaultLocaleSlug: item.nameTemplate ? getSlugs({ draft }).defaultLocaleSlug : '',
  });
};

/**
 * Get the public path of the folder a file that has not been saved to the repository yet will be
 * saved to, with any template tags like `{{year}}` or `{{slug}}` and entry-relative paths resolved
 * with the current draft content, the same way as when the entry is saved.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {AssetFolderInfo | undefined} args.folder Folder the file is saved to.
 * @returns {string} Public path, e.g. `/uploads/2026/12`. Empty if the folder is unknown or has an
 * empty public path.
 */
export const getResolvedFolderPublicPath = ({ draft, folder }) => {
  const { entryRelative, publicPath = '' } = folder ?? {};

  // Nothing has to be resolved if the path is absolute and has no template tags
  if (!folder || (!entryRelative && !hasTemplateTags(publicPath))) {
    return publicPath;
  }

  const { resolvedPublicPath } = getResolvedFolderPaths({ draft, folder });

  return resolvedPublicPath.replace(EMPTY_PATH_SEGMENT_REGEX, '');
};

/**
 * Get the public path to be displayed for a file that has not been saved to the repository yet. An
 * unsaved file is a pending upload cached in the draft and referenced with a temporary blob URL, so
 * the path has to be resolved the same way as it will be when the entry is saved, including any
 * template tags like `{{slug}}` and entry-relative paths.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft holding the file.
 * @param {string} args.blobURL Blob URL of the file, which is the current field value.
 * @param {string} args.fileName File name to be appended to the resolved folder path.
 * @returns {string} Path to be displayed. It’s the file name alone if the target folder is unknown
 * or the public path is empty.
 */
export const getUnsavedFileDisplayPath = ({ draft, blobURL, fileName }) => {
  const { folder, subfolderPath } = draft.files[blobURL] ?? {};

  // The file sits in the subfolder it was picked for, if any
  return createPublicURL(
    getResolvedFolderPublicPath({ draft, folder }),
    createPath([subfolderPath, fileName]),
  );
};

/**
 * Get the path to display for a File/Image field value. For an unsaved file, this is the public
 * path where the file will be stored, with any template tags like `{{slug}}` and entry-relative
 * paths resolved with the current draft content. It will be the same as the final path in most
 * cases, but it could be different if a file with the same name already exists in the assets
 * folder, and the new file is renamed to avoid conflicts, or if the entry slug changes before
 * saving.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.value Field value: a path, a complete URL or the blob URL of an unsaved
 * file.
 * @param {string} [args.unsavedFileName] Name the unsaved file will be saved with, if the value is
 * the blob URL of an unsaved file.
 * @returns {string} The path to display. If the folder could not be determined, it will only be
 * the file name. It’s empty for an empty value or a blob URL not referring to an unsaved file.
 */
export const getFileDisplayPath = ({ draft, value, unsavedFileName }) => {
  // A value read from a file may be a number or another non-string value
  if (!value || typeof value !== 'string') {
    return '';
  }

  if (unsavedFileName) {
    return getUnsavedFileDisplayPath({
      draft,
      blobURL: value,
      fileName: decodeURISafely(unsavedFileName.normalize()),
    });
  }

  if (value.startsWith('blob:')) {
    return '';
  }

  const decodedValue = decodeURISafely(value);

  // Truncate query string for display. This is mainly for Unsplash URLs which have a long query
  // string for image parameters.
  if (isURL(decodedValue)) {
    const url = new URL(decodedValue);

    if (url.search) {
      url.search = '';

      return `${url}…`;
    }
  }

  return decodedValue;
};

/**
 * Check if an asset is filed under a folder with template tags, like `{{media_folder}}/{{year}}`,
 * while it’s listed by a folder without any, e.g. Global Assets. Such a folder isn’t offered in the
 * asset browser, so its assets are listed by the folder they’re stored below.
 * @param {Asset} asset Asset.
 * @param {AssetFolderInfo | undefined} folder Folder listing the asset.
 * @returns {boolean} Result.
 */
const isFiledUnderTemplateFolder = (asset, folder) =>
  !!asset.folder?.hasTemplateTags && !folder?.hasTemplateTags;

/**
 * Check if an asset is in the selected folder.
 * @param {object} args Arguments.
 * @param {Asset} args.asset Asset to check.
 * @param {AssetFolderInfo | undefined} args.folder Selected folder.
 * @param {string | undefined} args.folderPath Target folder path.
 * @returns {boolean} `true` if the asset is in the selected folder.
 */
export const isAssetInSelectedFolder = ({ asset, folder, folderPath }) => {
  if (folder === undefined) {
    return false;
  }

  if (!folder.entryRelative) {
    return (
      !asset.folder?.entryRelative &&
      (asset.folder?.internalPath === folder.internalPath ||
        isFiledUnderTemplateFolder(asset, folder)) &&
      isInTargetFolder({ path: asset.path, folderPath })
    );
  }

  // The target folder path of an entry-relative folder is resolved against the entry, so the path
  // alone tells whether the asset is stored next to it. The folder the asset is filed under can’t
  // be compared: a folder in a custom editor component has no collection, hence no base folder,
  // and an asset may be filed under an enclosing global folder instead
  return isInTargetFolder({ path: getDirName(asset.path), folderPath });
};

/**
 * Check if an unsaved asset listed in a folder is saved to another folder: one with template tags,
 * which the folder lists; see {@link isFiledUnderTemplateFolder}. The file is listed at the folder
 * root, while the directory it goes to is only resolved on save, so it neither clashes with nor
 * replaces an asset listed beside it.
 * @param {object} args Arguments.
 * @param {Asset} args.asset Asset.
 * @param {AssetFolderInfo | undefined} args.folder Folder the asset is listed in.
 * @returns {boolean} Result.
 */
export const isAssetSavedElsewhere = ({ asset, folder }) =>
  !!asset.unsaved && isFiledUnderTemplateFolder(asset, folder);

/**
 * Give unsaved assets the file names these will actually get once the entry is saved, so no two
 * assets in the list end up with the same path. An unsaved asset is created with a provisional path
 * made of the target folder path and the raw file name, which can collide with an existing asset or
 * with another pending file of the same name. The renaming logic mirrors `replaceBlobURL()`, which
 * determines the final names at save time.
 * @param {object} args Arguments.
 * @param {Asset[]} args.savedAssets Saved assets in the selected folder.
 * @param {Asset[]} args.unsavedAssets Unsaved assets in the selected folder.
 * @param {boolean} args.slugificationEnabled Whether the file names are slugified on upload.
 * @returns {{ savedAssets: Asset[], unsavedAssets: Asset[] }} Assets with unique paths. A saved
 * asset that a pending file is going to overwrite is excluded, because the pending file already
 * represents it in the list.
 */
export const resolveUnsavedAssetPaths = ({ savedAssets, unsavedAssets, slugificationEnabled }) => {
  if (!unsavedAssets.length) {
    return { savedAssets, unsavedAssets };
  }

  /** @type {Map<string, string[]>} Map of a directory name to the file names in that directory. */
  const namesByDir = new Map();
  /** @type {Set<string>} Paths of the saved assets to be overwritten. */
  const replacedPaths = new Set();

  savedAssets.forEach(({ path, name }) => {
    getOrCreate(namesByDir, getDirName(path), () => []).push(name.normalize());
  });

  const resolvedUnsavedAssets = unsavedAssets.map((asset) => {
    const { name, path, replace } = asset;
    const dirName = getDirName(path);
    const namesInDir = namesByDir.get(dirName) ?? [];

    // A replacing file keeps its original name because it overwrites the existing asset
    const newName = formatFileName(name, {
      slugificationEnabled,
      assetNamesInSameFolder: replace ? [] : namesInDir,
    });

    const newPath = dirName ? `${dirName}/${newName}` : newName;

    if (replace) {
      replacedPaths.add(newPath);
    } else {
      namesInDir.push(newName.normalize());
      namesByDir.set(dirName, namesInDir);
    }

    return newPath === path ? asset : { ...asset, name: newName, path: newPath };
  });

  return {
    savedAssets: replacedPaths.size
      ? savedAssets.filter(({ path }) => !replacedPaths.has(path))
      : savedAssets,
    unsavedAssets: resolvedUnsavedAssets,
  };
};

/**
 * Get the list of assets to show in the asset library, filtered by the selected folder, kind and
 * accepted file types.
 * @param {object} args Arguments.
 * @param {MediaLibraryAssetKind | undefined} args.kind Asset kind.
 * @param {string} [args.accept] File types the field accepts, as given by `getAcceptedFileTypes()`.
 * An existing file is never transformed, so one of another type can’t be used.
 * @param {AssetFolderInfo | undefined} args.folder Selected folder.
 * @param {string | undefined} args.folderPath Target folder path.
 * @param {Asset[]} args.unsavedAssets Unsaved assets.
 * @param {File[]} [args.uncheckedFiles] Files just dropped or picked in the asset selection dialog.
 * Their assets are listed whatever their kind and type: a file is only checked once it’s processed,
 * as a transformation can change its format.
 * @param {boolean} [args.slugificationEnabled] Whether the file names are slugified on upload.
 * @returns {Asset[]} List of assets to show in the asset library.
 */
export const listAssets = ({
  kind,
  accept,
  folder,
  folderPath,
  unsavedAssets,
  uncheckedFiles = [],
  slugificationEnabled = false,
}) => {
  /**
   * Check if the given asset belongs to the selected folder.
   * @param {Asset} asset Asset to check.
   * @returns {boolean} `true` if the asset is in the selected folder.
   */
  const isInSelectedFolder = (asset) => isAssetInSelectedFolder({ asset, folder, folderPath });
  /**
   * Check if an unsaved asset is saved to another folder than the selected one.
   * @param {Asset} asset Unsaved asset.
   * @returns {boolean} Result.
   */
  const isSavedElsewhere = (asset) => isAssetSavedElsewhere({ asset, folder });
  const listedUnsavedAssets = unsavedAssets.filter(isInSelectedFolder);

  const resolved = resolveUnsavedAssetPaths({
    // An asset from a contributor’s pull request is theirs to show with their entry, not one to
    // offer for any other: it isn’t on the configured branch, and it may shadow a published
    // file. Nor is a file waiting for review, which an entry would link to before it is
    // published, or one whose deletion is
    savedAssets: allAssets.current.filter(
      (asset) =>
        isInSelectedFolder(asset) &&
        !isAwaitingReview(asset) &&
        getAssetReview(asset)?.kind !== 'delete' &&
        !parseForkBranchName(asset.workflow?.branch ?? ''),
    ),
    unsavedAssets: listedUnsavedAssets.filter((asset) => !isSavedElsewhere(asset)),
    slugificationEnabled,
  });

  // A file saved to another folder is neither renamed after, nor takes the place of, an asset
  // listed beside it, as it’s not saved there
  const { unsavedAssets: unsavedAssetsSavedElsewhere } = resolveUnsavedAssetPaths({
    savedAssets: [],
    unsavedAssets: listedUnsavedAssets.filter(isSavedElsewhere),
    slugificationEnabled,
  });

  return (
    [...unsavedAssetsSavedElsewhere, ...resolved.unsavedAssets, ...resolved.savedAssets]
      .filter(
        (asset) =>
          (!!asset.file && uncheckedFiles.includes(asset.file)) ||
          // An asset’s `type` property isn’t a MIME type, so the file name alone gives one
          ((!kind || kind === asset.kind) && isAcceptedFile({ name: asset.name }, accept)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      // Unsaved assets should go first
      .sort((a, b) => Number(!!b.unsaved) - Number(!!a.unsaved))
  );
};

/**
 * Find an unsaved asset with the same content and folder. Any folder with the same path counts as
 * the same one, as `processResource()` takes it.
 * @param {object} args Arguments.
 * @param {string} args.sha Git object ID (SHA-1 hash) of the file.
 * @param {AssetFolderInfo | undefined} args.folder Asset folder.
 * @param {Asset[]} args.unsavedAssets Unsaved assets.
 * @returns {Asset | undefined} Unsaved asset, if any.
 */
export const findSameUnsavedAsset = ({ sha, folder, unsavedAssets }) =>
  unsavedAssets.find(
    (asset) =>
      !!asset.file &&
      asset.sha === sha &&
      // A file dropped where there is no folder has none either
      (asset.folder === folder || (!!asset.folder && !!folder && isAssetInFolder(asset, folder))),
  );
