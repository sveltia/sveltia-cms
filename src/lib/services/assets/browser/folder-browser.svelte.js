import {
  createEditedAsset,
  getDroppedAssetsWithEdited,
  getDroppedResources,
  getPickedFolderPublicPaths,
  getRedirectedUploadFolder,
  getUploadTarget,
} from '$lib/services/assets/browser/select-assets-dialog.svelte';
import { hasFixedPath } from '$lib/services/assets/fixed-path';
import { revokeBlobURLIfNeeded } from '$lib/services/assets/info';
import { isCmsFolderPath } from '$lib/services/assets/reserved';
import { getSubfolders, getTakenNames } from '$lib/services/assets/subfolders';
import {
  findSameUnsavedAsset,
  getResolvedFolderPublicPath,
} from '$lib/services/contents/fields/file/helpers';
import { createFolderAssetListing } from '$lib/services/contents/fields/file/listing.svelte';
import { convertFileItemToAsset } from '$lib/services/contents/fields/file/process';
import { createPath, getDirName, getGitHash, processUniqueFiles } from '$lib/services/utils/file';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * AssetSubfolder,
 * EntryDraft,
 * InternalLocaleCode,
 * MediaLibraryAssetKind,
 * SelectedResource,
 * } from '$lib/types/private';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * What a {@link FolderBrowser} is made from.
 * @typedef {object} FolderBrowserOptions
 * @property {boolean} open Whether the dialog is open. It stays mounted while closed.
 * @property {AssetLibraryFolderMap} assetLibraryFolderMap Folders offered.
 * @property {string | undefined} folderKey Key of the selected folder in the map, or `undefined` if
 * another location is selected.
 * @property {EntryDraft | null | undefined} draft Associated entry draft.
 * @property {InternalLocaleCode | undefined} locale Locale the assets are selected for.
 * @property {MediaLibraryAssetKind | undefined} kind Asset kind.
 * @property {string | undefined} accept Accepted file type specifiers.
 * @property {boolean | undefined} slugificationEnabled Whether file names are slugified.
 * @property {string} searchTerms Search terms, if any.
 * @property {boolean} multiple Whether more than one item can be selected.
 * @property {boolean} selectFolder Whether a folder is to be selected instead of files.
 */

/**
 * Repository folder being browsed in the Select Assets dialog, along with the files dropped in the
 * dialog, created with {@link createFolderBrowser}.
 * @typedef {object} FolderBrowser
 * @property {AssetFolderInfo | undefined} folder Selected folder.
 * @property {string | undefined} folderPath Path of the selected folder, resolved for the entry.
 * @property {boolean} browsingSubfolders Whether the folder is browsed by subfolder, like in the
 * Asset Library. A search looks through the whole folder instead, listing the matches with their
 * paths.
 * @property {string} subfolderPath Path of the subfolder being browsed, relative to the selected
 * folder. Empty at the folder root.
 * @property {string} browsedPath Path of the directory being browsed, which is where uploaded files
 * go.
 * @property {Asset[]} assets Assets to be shown: those right in the browsed directory, or every
 * asset listed during a search.
 * @property {AssetSubfolder[]} subfolders Subfolders of the browsed directory.
 * @property {string[]} takenNames Names already taken in the browsed directory, which a new folder
 * can’t be given, including the names of the folders leading to another asset folder nested in it.
 * @property {boolean} uploadDisabled Whether nothing can be uploaded to or created in the browsed
 * directory: one the CMS itself is usually served from, such as `admin`, or one in a read-only
 * folder, such as a read-only asset collection offered to every field.
 * @property {string} redirectedUploadPath Public path of the folder an uploaded file goes to
 * instead of the browsed directory, to tell the user. Empty if it’s not redirected.
 * @property {Asset[]} clashCandidates Listed assets an uploaded file could replace.
 * @property {string[]} selectedSubfolderPaths Paths of the subfolders selected when a folder is to
 * be picked. Without any, the directory being browsed is what gets picked. A single selection is
 * cleared on going to another directory, while a multiple selection is kept, like the selected
 * assets, so folders can be picked from anywhere.
 * @property {string[]} pickedPublicPaths Public paths of the folders to be picked. Empty unless a
 * folder is to be picked from a folder that can be browsed.
 * @property {(path: string) => void} navigate Go to another directory, given by its path relative
 * to the selected folder.
 * @property {(subfolder: AssetSubfolder, selected: boolean) => void} selectSubfolder Select or
 * deselect a subfolder.
 * @property {() => void} goToRoot Go back to the folder root, clearing the subfolder selection.
 * @property {(files: File[], replace: boolean) => Promise<SelectedResource[]>} addFiles List
 * dropped files, which replace existing assets with the same names if asked, and get the resources
 * to select.
 * @property {(asset: Asset, file: File, edit: ImageEdit) => Promise<Asset | undefined>}
 * addEditedImage List an edited image in place of the original, and get its asset, or `undefined`
 * if the dialog has been closed in the meantime.
 * @property {() => void} reset Forget the dropped files and go back to the folder root.
 */

/**
 * Create the state of the repository folder being browsed in the Select Assets dialog. Call it
 * during component initialization, as it sets up effects.
 * @param {() => FolderBrowserOptions} getOptions Function returning the options, so the state
 * follows their changes.
 * @returns {FolderBrowser} Folder browser.
 */
export const createFolderBrowser = (getOptions) => {
  // Each option is followed on its own, so that typing a search term, say, doesn’t have all the
  // assets listed again
  const {
    open,
    assetLibraryFolderMap,
    folderKey,
    draft,
    locale,
    kind,
    accept,
    slugificationEnabled,
    searchTerms,
    multiple,
    selectFolder,
  } = $derived(getOptions());

  let subfolderPath = $state('');
  /** @type {string[]} */
  let selectedSubfolderPaths = $state.raw([]);
  /** @type {Asset[]} */
  let droppedAssets = $state.raw([]);

  const folder = $derived(
    folderKey === undefined ? undefined : assetLibraryFolderMap[folderKey].folder,
  );

  // Existing files are limited to the accepted types, while the files dropped or picked here are
  // only checked once inserted and processed, as a transformation can change their format
  const listing = createFolderAssetListing(() => ({
    draft,
    folder,
    locale,
    kind,
    accept,
    slugificationEnabled,
    droppedAssets,
  }));

  const { targetFolderPath: folderPath, listedAssets } = $derived(listing);

  const browsingSubfolders = $derived(
    hasFixedPath(folder) && folderPath !== undefined && !searchTerms,
  );

  const browsedPath = $derived(createPath([folderPath, subfolderPath]));

  const uploadDisabled = $derived(
    (folder !== undefined && isCmsFolderPath(browsedPath)) || !!folder?.readonly,
  );

  // The field’s folder with template tags, like `{{media_folder}}/{{year}}/{{month}}`, while the
  // root of Global Assets that lists its assets is browsed. Not when a folder is to be picked, as
  // nothing is uploaded, or when nothing can be uploaded here
  const redirectedFolder = $derived(
    selectFolder || uploadDisabled
      ? undefined
      : getRedirectedUploadFolder({
          assetLibraryFolderMap,
          folderKey,
          subfolderPath,
        }),
  );

  // The assets in that folder, which a file uploaded there could replace, as with a file dropped
  // on the field. The draft’s files are only read while files can go there, as the dialog stays
  // mounted while closed
  const redirectedListing = createFolderAssetListing(() => ({
    draft: open && redirectedFolder ? draft : undefined,
    folder: redirectedFolder,
    locale,
    kind,
    accept,
    slugificationEnabled,
  }));

  // Dropped files go right in the browsed directory, even during a search, so only these can be
  // replaced by one
  const browsedDirAssets = $derived(
    listedAssets.filter(({ path }) => getDirName(path) === browsedPath),
  );

  const uploadTarget = $derived(
    getUploadTarget({
      selectedFolder: folder,
      redirectedFolder,
      browsedDirAssets,
      redirectedFolderAssets: redirectedListing.listedAssets,
    }),
  );

  const assets = $derived(browsingSubfolders ? browsedDirAssets : listedAssets);

  const subfolders = $derived(
    browsingSubfolders ? getSubfolders({ dirPath: browsedPath, assets: listedAssets }) : [],
  );

  const takenNames = $derived(
    getTakenNames({
      subfolders,
      fileNames: assets.map(({ name }) => name),
      // Only read by the new folder dialog, which is there while subfolders are browsed
      dirPath: browsedPath,
    }),
  );

  /**
   * List a dropped file.
   * @param {File} file File.
   * @param {boolean} replace Whether the file replaces an existing asset with the same name.
   * @returns {Promise<{ asset: Asset, replace: boolean }>} Asset for the file, which is the one
   * already pending upload if the same file is, and whether it replaces an existing asset.
   */
  const addFile = async (file, replace) => {
    const sha = await getGitHash(file);
    // The file is listed in the directory being browsed, but saved to the redirected folder if any
    const { folder: uploadFolder } = uploadTarget;

    const pendingAsset = findSameUnsavedAsset({
      sha,
      folder: uploadFolder,
      unsavedAssets: listing.unsavedAssets,
    });

    if (pendingAsset) {
      // The pending file is selected rather than listed twice, and keeps its own way of saving
      return { asset: pendingAsset, replace: !!pendingAsset.replace };
    }

    const asset = await convertFileItemToAsset({
      file,
      folder: uploadFolder,
      targetFolderPath: folderPath,
      // The file goes to the subfolder being browsed, or the one the search started from
      subfolderPath,
      replace,
    });

    droppedAssets = [...droppedAssets, asset];

    return { asset, replace };
  };

  /**
   * Go back to the folder root.
   */
  const goToRoot = () => {
    subfolderPath = '';
    selectedSubfolderPaths = [];
  };

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described in the type */
    get folder() {
      return folder;
    },
    get folderPath() {
      return folderPath;
    },
    get browsingSubfolders() {
      return browsingSubfolders;
    },
    get subfolderPath() {
      return subfolderPath;
    },
    get browsedPath() {
      return browsedPath;
    },
    get assets() {
      return assets;
    },
    get subfolders() {
      return subfolders;
    },
    get takenNames() {
      return takenNames;
    },
    get uploadDisabled() {
      return uploadDisabled;
    },
    get redirectedUploadPath() {
      return redirectedFolder && draft
        ? getResolvedFolderPublicPath({ draft, folder: redirectedFolder })
        : '';
    },
    get clashCandidates() {
      return uploadTarget.clashCandidates;
    },
    get selectedSubfolderPaths() {
      return selectedSubfolderPaths;
    },
    get pickedPublicPaths() {
      return getPickedFolderPublicPaths({
        selectFolder,
        browsingSubfolders,
        folder,
        basePath: folderPath,
        subfolderPath,
        selectedSubfolderPaths,
      });
    },
    navigate: (path) => {
      subfolderPath = path;

      if (!multiple) {
        selectedSubfolderPaths = [];
      }
    },
    selectSubfolder: ({ path }, selected) => {
      const otherPaths = selectedSubfolderPaths.filter((p) => p !== path);

      // The list box reports the folder that loses a single selection after the one that gets it,
      // if it comes later in the list, so only the given folder is removed on deselection
      selectedSubfolderPaths = selected ? [...(multiple ? otherPaths : []), path] : otherPaths;
    },
    goToRoot,
    addFiles: async (files, replace) =>
      getDroppedResources(await processUniqueFiles(files, (file) => addFile(file, replace))),
    addEditedImage: async (asset, file, edit) => {
      const editedAsset = await createEditedAsset({ asset, file, edit, droppedAssets });

      // The dropped files are gone
      if (!open) {
        revokeBlobURLIfNeeded(editedAsset.blobURL);

        return undefined;
      }

      // Other files may have been dropped in the meantime
      const newAssets = getDroppedAssetsWithEdited({ droppedAssets, asset, editedAsset });

      if (newAssets.length === droppedAssets.length) {
        // The original has been replaced
        revokeBlobURLIfNeeded(asset.blobURL);
      }

      droppedAssets = newAssets;

      return editedAsset;
    },
    reset: () => {
      goToRoot();
      // The blob URLs of dropped files belong to the dialog, since the field takes the file itself
      // on Insert
      droppedAssets.forEach(({ blobURL }) => revokeBlobURLIfNeeded(blobURL));
      droppedAssets = [];
      listing.reset();
      redirectedListing.reset();
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
