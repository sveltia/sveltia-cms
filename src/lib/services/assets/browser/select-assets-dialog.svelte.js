import { getAssetKey } from '$lib/services/assets';
import { hasFixedPath } from '$lib/services/assets/fixed-path';
import { getFocalPointInRegion } from '$lib/services/assets/focal-point';
import { createDisplayBlobURL, getFolderPublicPath } from '$lib/services/assets/info';
import { isCmsFolderPath } from '$lib/services/assets/reserved';
import { getRelativePath } from '$lib/services/assets/subfolders';
import {
  getDefaultAssetFolder,
  isAssetSavedElsewhere,
} from '$lib/services/contents/fields/file/helpers';
import { getDroppedFileDestination } from '$lib/services/contents/fields/file/resources';
import {
  findPreferredLibraryName,
  getUploadServiceId,
} from '$lib/services/integrations/media-libraries/options';
import {
  allStockAssetProviders,
  getStockAssetMediaLibraryOptions,
} from '$lib/services/integrations/media-libraries/stock';
import { getDirName, getGitHash } from '$lib/services/utils/file';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * ExternalAsset,
 * MediaLibraryFetchOptions,
 * MediaLibraryService,
 * SelectedResource,
 * } from '$lib/types/private';
 * @import { MediaField, StockAssetProviderName } from '$lib/types/public';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Sort services by their label in alphabetical order.
 * @param {[string, { serviceLabel: string }]} a First service entry.
 * @param {[string, { serviceLabel: string }]} b Second service entry.
 * @returns {number} Sorting order value.
 */
export const sortServicesByName = (a, b) => {
  const nameA = a[1].serviceLabel.toLowerCase();
  const nameB = b[1].serviceLabel.toLowerCase();

  return nameA.localeCompare(nameB);
};

/**
 * Prefix of the name of a default library (repository) folder in the Select Assets dialog, followed
 * by the folder’s key in the asset library folder map, e.g. `default-collection`.
 */
const DEFAULT_LIBRARY_NAME_PREFIX = 'default-';

/**
 * Get the name of a default library (repository) folder in the Select Assets dialog.
 * @param {string} key Key of the folder in the asset library folder map, e.g. `collection` or
 * `assets:icons`.
 * @returns {string} Library name, e.g. `default-collection`.
 */
export const getDefaultLibraryName = (key) => `${DEFAULT_LIBRARY_NAME_PREFIX}${key}`;

/**
 * Get the key of a default library (repository) folder in the asset library folder map from its
 * name in the Select Assets dialog.
 * @param {string} name Library name, e.g. `default-collection`.
 * @returns {string | undefined} Key, e.g. `collection`, or `undefined` if the library isn’t a
 * repository folder, but a cloud storage service or a stock photo provider.
 */
export const getDefaultLibraryFolderKey = (name) =>
  name.startsWith(DEFAULT_LIBRARY_NAME_PREFIX)
    ? name.slice(DEFAULT_LIBRARY_NAME_PREFIX.length)
    : undefined;

/**
 * Check if a repository folder is offered in the Select Assets dialog. Folder selection takes a
 * folder that can be browsed by subfolder.
 * @param {{ folder: AssetFolderInfo | undefined, enabled: boolean }} entry Folder map entry.
 * @param {boolean} selectFolder Whether a folder is to be selected instead of files.
 * @returns {boolean} Result.
 */
export const isFolderOffered = ({ folder, enabled }, selectFolder) =>
  enabled && (!selectFolder || hasFixedPath(folder));

/**
 * Get the name of the first repository folder offered in the dialog, which is selected when the
 * dialog opens.
 * @param {object} args Arguments.
 * @param {AssetLibraryFolderMap} args.assetLibraryFolderMap Asset library folder map.
 * @param {boolean} args.isDefaultLibraryEnabled Whether the default media library is enabled.
 * @param {boolean} args.selectFolder Whether a folder is to be selected instead of files.
 * @returns {string | undefined} Library name, e.g. `default-collection`, or `undefined` if no
 * folder is offered.
 */
export const getFirstDefaultLibraryName = ({
  assetLibraryFolderMap,
  isDefaultLibraryEnabled,
  selectFolder,
}) => {
  if (!isDefaultLibraryEnabled) {
    return undefined;
  }

  const id = Object.entries(assetLibraryFolderMap).find(([, entry]) =>
    isFolderOffered(entry, selectFolder),
  )?.[0];

  return id ? getDefaultLibraryName(id) : undefined;
};

/**
 * Get the name of the location selected when the dialog opens: the first location marked with the
 * `default` option that’s offered, or else the first repository folder offered, or else
 * the first cloud storage service if there are files to be uploaded to it, or else the first
 * external service.
 * @param {object} args Arguments.
 * @param {AssetLibraryFolderMap} args.assetLibraryFolderMap Asset library folder map.
 * @param {boolean} args.isDefaultLibraryEnabled Whether the default media library is enabled.
 * @param {boolean} args.selectFolder Whether a folder is to be selected instead of files.
 * @param {boolean} args.hasPendingFiles Whether files dropped on the field are waiting to be
 * uploaded to a cloud storage service.
 * @param {[string, MediaLibraryService][]} args.cloudServiceEntries Cloud storage services offered.
 * @param {[string, MediaLibraryService][]} args.externalServiceEntries Cloud storage services and
 * stock asset providers offered, sorted by name.
 * @param {string[]} [args.preferredLibraryNames] Names of the media libraries marked with the
 * `default` option, in order of precedence. The default library, `default`, stands for the first
 * repository folder offered.
 * @returns {string} Library name. Empty if no location is offered, which is the case when a folder
 * is to be selected but the field has no folder that can be browsed.
 */
export const getInitialLibraryName = ({
  assetLibraryFolderMap,
  isDefaultLibraryEnabled,
  selectFolder,
  hasPendingFiles,
  cloudServiceEntries,
  externalServiceEntries,
  preferredLibraryNames = [],
}) => {
  const firstDefaultLibraryName = getFirstDefaultLibraryName({
    assetLibraryFolderMap,
    isDefaultLibraryEnabled,
    selectFolder,
  });

  // A cloud storage service isn’t offered when a folder is to be selected, or when it’s disabled
  // for the field. Files waiting to be uploaded need a service that can take them.
  const preferredName = findPreferredLibraryName({
    preferredLibraryNames,
    repositoryAvailable: !!firstDefaultLibraryName,
    cloudServiceEntries,
    uploadRequired: hasPendingFiles,
  });

  if (preferredName && preferredName !== 'default') {
    return preferredName;
  }

  if (firstDefaultLibraryName) {
    return firstDefaultLibraryName;
  }

  // A cloud storage service can take the files to be uploaded
  const [serviceId] = (hasPendingFiles ? cloudServiceEntries[0] : undefined) ??
    externalServiceEntries[0] ?? [''];

  return serviceId;
};

/**
 * Find the key of the folder map entry that offers the given folder in the dialog.
 * @param {AssetLibraryFolderMap} assetLibraryFolderMap Asset library folder map.
 * @param {AssetFolderInfo} folder Folder.
 * @returns {string | undefined} Key, e.g. `collection`, or `undefined` if the folder isn’t offered.
 */
const findOfferedFolderKey = (assetLibraryFolderMap, folder) =>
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
 * Get the name of the location a file retrieved from a URL goes to: the one files dropped on the
 * field go to, which is the field’s default repository folder or a cloud storage service that can
 * upload them. Like dropping, retrieving isn’t offered if no location can take the file, or if
 * several can and none is marked with the `default` option, to avoid confusion about where the
 * file will be stored.
 * @param {object} args Arguments.
 * @param {AssetLibraryFolderMap} args.assetLibraryFolderMap Asset library folder map.
 * @param {boolean} args.isDefaultLibraryEnabled Whether the default media library is enabled.
 * @param {[string, MediaLibraryService][]} args.cloudServiceEntries Cloud storage services offered.
 * @param {string[]} [args.preferredLibraryNames] Names of the media libraries marked with the
 * `default` option, in order of precedence. `default` stands for the repository.
 * @returns {string | undefined} Library name, e.g. `default-collection` or `aws-s3`, or `undefined`
 * if the file can’t be stored.
 */
export const getRetrievalLibraryName = ({
  assetLibraryFolderMap,
  isDefaultLibraryEnabled,
  cloudServiceEntries,
  preferredLibraryNames = [],
}) => {
  const folder = isDefaultLibraryEnabled ? getDefaultAssetFolder(assetLibraryFolderMap) : undefined;

  // The folder has to be offered in the dialog, or be the one a file uploaded at the root of Global
  // Assets goes to, and writable: a folder the CMS itself is served from, such as `admin`, can’t be
  // changed either
  const folderKey =
    folder && !folder.readonly && !isCmsFolderPath(folder.internalPath ?? '')
      ? (findOfferedFolderKey(assetLibraryFolderMap, folder) ??
        (getRedirectedUploadFolder({ assetLibraryFolderMap, folderKey: 'global' })
          ? 'global'
          : undefined))
      : undefined;

  const { destination, ambiguous } = getDroppedFileDestination({
    repositoryAvailable: !!folderKey,
    cloudServiceEntries,
    preferredLibraryNames,
  });

  if (!destination || ambiguous) {
    return undefined;
  }

  if (destination === 'repository') {
    return getDefaultLibraryName(/** @type {string} */ (folderKey));
  }

  // A cloud destination means a service can upload the file
  return /** @type {string} */ (getUploadServiceId({ preferredLibraryNames, cloudServiceEntries }));
};

/**
 * Get the stock asset providers offered in the dialog, sorted by name.
 * @param {object} args Arguments.
 * @param {MediaField} [args.fieldConfig] Field configuration.
 * @param {boolean} args.selectFolder Whether a folder is to be selected instead of files. A folder
 * can only be picked from the repository, so no provider is offered then.
 * @param {boolean} args.isDefaultLibraryEnabled Whether the default media library is enabled.
 * @returns {[string, MediaLibraryService][]} Provider entries.
 */
export const getStockAssetProviderEntries = ({
  fieldConfig,
  selectFolder,
  isDefaultLibraryEnabled,
}) => {
  if (selectFolder) {
    return [];
  }

  const { providers = [] } = getStockAssetMediaLibraryOptions({ fieldConfig });

  return Object.entries(allStockAssetProviders)
    .filter(
      ([serviceId, { hotlinking }]) =>
        providers.includes(/** @type {StockAssetProviderName} */ (serviceId)) &&
        // When hotlinking is not required, files are downloaded and then uploaded to the
        // repository, so the default library has to be configured.
        (hotlinking || isDefaultLibraryEnabled),
    )
    .sort(sortServicesByName);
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
 * Get the subfolder an unsaved asset is going to be saved to, which its provisional path holds.
 * @param {Asset} asset Unsaved asset.
 * @param {string | undefined} targetFolderPath Path of the target folder.
 * @returns {string} Subfolder path relative to the target folder. Empty for the folder root.
 */
export const getUnsavedAssetSubfolderPath = ({ path }, targetFolderPath) =>
  targetFolderPath !== undefined ? getDirName(getRelativePath(path, targetFolderPath)) : '';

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
  // E.g. the credit of a stock photo. The focal point is kept over the same spot
  const { unsavedMetadata: metadata, ...rest } = original ?? { ...asset, replace: false };
  const { focus: oldFocus, ...otherMetadata } = metadata ?? {};
  const focus = oldFocus ? getFocalPointInRegion(oldFocus, edit) : undefined;

  return {
    // The listed asset can have another name than the dropped file, not to clash with a saved one
    ...rest,
    ...(metadata ? { unsavedMetadata: { ...otherMetadata, ...(focus ? { focus } : {}) } } : {}),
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

/**
 * Get the selection once an unsaved image has been edited: the edited image takes the place of the
 * original, or is added to the selection if the original wasn’t selected.
 * @param {object} args Arguments.
 * @param {SelectedResource[]} args.resources Currently selected resources.
 * @param {Asset} args.asset Asset that has been edited.
 * @param {Asset} args.editedAsset Asset for the edited image.
 * @param {boolean} [args.multiple] Whether multiple resources can be selected.
 * @returns {SelectedResource[]} New selection.
 */
export const getSelectionWithEditedAsset = ({
  resources,
  asset,
  editedAsset,
  multiple = false,
}) => {
  const key = getAssetKey(asset);
  const index = resources.findIndex((r) => !!r.asset && getAssetKey(r.asset) === key);
  const resource = { asset: editedAsset, replace: !!editedAsset.replace };

  if (index !== -1) {
    return resources.with(index, resource);
  }

  return multiple ? [...resources, resource] : [resource];
};

/**
 * Get the resources to hand over to the field once the Insert button is clicked. An unsaved asset
 * becomes the file to be saved, along with its target folder and subfolder.
 * @param {object} args Arguments.
 * @param {SelectedResource[]} args.resources Selected resources.
 * @param {string | undefined} args.targetFolderPath Path of the target folder.
 * @returns {SelectedResource[]} Resources.
 */
export const getInsertedResources = ({ resources, targetFolderPath }) =>
  resources.map((resource) => {
    const { asset, replace } = resource;

    if (!asset?.unsaved) {
      return $state.snapshot(resource);
    }

    // The `File` is taken as is: `$state.snapshot()` would clone it with `structuredClone()`, and
    // the copy would then have to be read and hashed all over again
    return {
      file: asset.file,
      folder: $state.snapshot(asset.folder),
      subfolderPath: getUnsavedAssetSubfolderPath(asset, targetFolderPath),
      replace,
      ...(asset.unsavedMetadata ? { metadata: $state.snapshot(asset.unsavedMetadata) } : {}),
    };
  });

/**
 * Get the selection with a newly selected resource. A single selection is replaced as a whole: the
 * list box only deselects the options it shows, so an earlier pick hidden by a search or left in
 * another folder would otherwise stay selected.
 * @param {object} args Arguments.
 * @param {SelectedResource[]} args.resources Currently selected resources.
 * @param {SelectedResource} args.resource Newly selected resource.
 * @param {(resource: SelectedResource) => boolean} args.isSame Function telling whether a selected
 * resource is the same as the new one, so that it is not listed twice.
 * @param {boolean} [args.multiple] Whether multiple resources can be selected.
 * @returns {SelectedResource[]} New selection.
 */
export const getSelectionWithResource = ({ resources, resource, isSame, multiple = false }) =>
  multiple ? [...resources.filter((r) => !isSame(r)), resource] : [resource];

/**
 * Get the resources selected on a location the user has just switched to. The URL entered under
 * Enter URL is kept while another location is browsed, so it’s selected again on coming back, while
 * the selection made on any other location starts afresh.
 * @param {object} args Arguments.
 * @param {string} args.libraryName Name of the location switched to.
 * @param {string} args.enteredURL URL entered under Enter URL, if any.
 * @returns {SelectedResource[]} Resources.
 */
export const getLocationResources = ({ libraryName, enteredURL }) => {
  const url = libraryName === 'enter-url' ? enteredURL.trim() : '';

  return url ? [{ url }] : [];
};

/**
 * Let a stock asset service know its assets have been inserted, if its API guidelines require it,
 * like Unsplash’s. The requests are not awaited, so they never hold up the insertion.
 * @param {object} args Arguments.
 * @param {MediaLibraryService['trackDownload']} args.trackDownload Service’s function to report a
 * used asset, if any.
 * @param {SelectedResource[]} args.resources Inserted resources.
 * @param {Map<string, ExternalAsset>} args.assets Selected assets, keyed by download URL.
 * @param {MediaLibraryFetchOptions} args.options Options, including the API key.
 */
export const trackInsertedExternalAssets = ({ trackDownload, resources, assets, options }) => {
  if (!trackDownload) {
    return;
  }

  resources.forEach(({ url }) => {
    const asset = url ? assets.get(url) : undefined;

    if (asset) {
      // The service never rejects, but an unexpected error mustn’t surface either
      trackDownload(asset, options).catch(() => {});
    }
  });
};
