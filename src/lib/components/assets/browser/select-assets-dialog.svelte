<script>
  import { _ } from '@sveltia/i18n';
  import {
    Alert,
    Button,
    Dialog,
    EmptyState,
    FilePicker,
    Icon,
    SearchBar,
    TextInput,
    Toast,
  } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import ExternalAssetsPanel from '$lib/components/assets/browser/external-assets-panel.svelte';
  import InternalAssetsPanel from '$lib/components/assets/browser/internal-assets-panel.svelte';
  import LocationSelector from '$lib/components/assets/browser/location-selector.svelte';
  import WidgetPanel from '$lib/components/assets/browser/widget-panel.svelte';
  import CreateSubfolderDialog from '$lib/components/assets/list/create-subfolder-dialog.svelte';
  import NewFolderButton from '$lib/components/assets/list/new-folder-button.svelte';
  import EditImageDialog from '$lib/components/assets/shared/edit-image-dialog.svelte';
  import ViewSwitcher from '$lib/components/common/page-toolbar/view-switcher.svelte';
  import { keepFocusIn } from '$lib/services/app/focus';
  import { getPendingUploadAction } from '$lib/services/assets/browser/pending-uploads';
  import {
    createEditedAsset,
    getDefaultLibraryFolderKey,
    getDroppedAssetsWithEdited,
    getDroppedResources,
    getInitialLibraryName,
    getInsertedResources,
    getLocationResources,
    getPickedFolderPublicPaths,
    getRedirectedUploadFolder,
    getRetrievalLibraryName,
    getSelectionWithEditedAsset,
    getStockAssetProviderEntries,
    getUploadTarget,
    isFolderOffered,
    sortServicesByName,
  } from '$lib/services/assets/browser/select-assets-dialog.svelte';
  import {
    getRetrievalErrorKey,
    isRetrievableURL,
    retrieveFileFromURL,
  } from '$lib/services/assets/browser/url-retrieval';
  import { fillLibraryPrefix } from '$lib/services/assets/external/prefix';
  import { hasFixedPath } from '$lib/services/assets/fixed-path';
  import { assetsLocked } from '$lib/services/assets/folders';
  import { revokeBlobURLIfNeeded } from '$lib/services/assets/info';
  import { isCmsFolderPath } from '$lib/services/assets/reserved';
  import { getRelativePath, getSubfolders, getTakenNames } from '$lib/services/assets/subfolders';
  import { selectAssetsView, showContentOverlay } from '$lib/services/contents/editor';
  import { checkDuplicates } from '$lib/services/contents/fields/file/duplicates.svelte';
  import {
    findSameUnsavedAsset,
    getResolvedFolderPublicPath,
  } from '$lib/services/contents/fields/file/helpers';
  import { createFolderAssetListing } from '$lib/services/contents/fields/file/listing.svelte';
  import { convertFileItemToAsset } from '$lib/services/contents/fields/file/process';
  import { getMediaLibraryOptions } from '$lib/services/integrations/media-libraries';
  import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
  import { getPreferredLibraryNames } from '$lib/services/integrations/media-libraries/options';
  import { allStockAssetProviders } from '$lib/services/integrations/media-libraries/stock';
  import { normalize } from '$lib/services/search/util';
  import { getApiKey } from '$lib/services/user/api-keys';
  import { env } from '$lib/services/user/env.svelte';
  import { createPath, getDirName, getGitHash, processUniqueFiles } from '$lib/services/utils/file';
  import { SUPPORTED_IMAGE_TYPES } from '$lib/services/utils/media/image';

  /**
   * @import {
   * Asset,
   * AssetLibraryFolderMap,
   * AssetSubfolder,
   * EntryDraft,
   * InternalLocaleCode,
   * MediaLibraryAssetKind,
   * MediaLibraryService,
   * SelectAssetsView,
   * SelectedResource,
   * } from '$lib/types/private';
   * @import { MediaField, MediaLibraries, StockAssetProviderName } from '$lib/types/public';
   * @import { FolderAssetListingOptions } from '$lib/services/contents/fields/file/listing.svelte';
   * @import { URLRetrievalError } from '$lib/services/assets/browser/url-retrieval';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to open the dialog.
   * @property {boolean} [multiple] Whether to allow selecting multiple assets.
   * @property {MediaLibraryAssetKind} [kind] Asset kind.
   * @property {string | undefined} [accept] Accepted file type specifiers.
   * @property {boolean} [canEnterURL] Whether to allow entering a URL.
   * @property {boolean} [selectFolder] Whether to select a folder instead of files, for a File
   * field with the `select_folder` option. Only the repository folders that can be browsed by
   * subfolder are offered, and the directory being browsed is what gets selected.
   * @property {EntryDraft | null | undefined} [draft] Associated entry draft.
   * @property {InternalLocaleCode} [locale] Locale the assets are selected for. With the
   * `multiple_folders` or `multiple_root_folders` i18n structure, each locale’s entry file has a
   * folder of its own, which entry-relative assets are listed from.
   * @property {MediaField} [fieldConfig] Field configuration.
   * @property {AssetLibraryFolderMap} assetLibraryFolderMap Default asset library folder map.
   * @property {[string, MediaLibraryService][]} enabledCloudServiceEntries List of enabled cloud
   * storage services.
   * @property {File[]} [pendingFiles] Files to be uploaded to the cloud service panel when the
   * dialog opens. These are typically files dropped on the file editor when only a cloud service is
   * available.
   * @property {(resources: SelectedResource[]) => void} [onSelect] Custom `Select` event handler
   * that will be called when the dialog is closed with the Insert button.
   * @property {() => void} [onClose] Custom `Close` event handler that will be called whenever the
   * dialog is closed, after `onSelect` if the Insert button was clicked.
   */

  /** @type {Props} */
  let {
    open = $bindable(false),
    multiple = false,
    kind,
    // svelte-ignore state_referenced_locally
    accept = kind === 'image' ? SUPPORTED_IMAGE_TYPES.join(',') : undefined,
    canEnterURL = true,
    selectFolder = false,
    draft = undefined,
    locale = undefined,
    fieldConfig,
    assetLibraryFolderMap,
    enabledCloudServiceEntries,
    onSelect = undefined,
    onClose = undefined,
    pendingFiles = $bindable([]),
  } = $props();

  const elementIdPrefix = $props.id();

  let enteredURL = $state('');
  let rawSearchTerms = $state('');
  /**
   * Path of the subfolder being browsed below the selected folder, relative to it. Empty at the
   * folder root.
   */
  let subfolderPath = $state('');
  /**
   * Paths of the subfolders selected when a folder is to be picked. Without any, the directory
   * being browsed is what gets picked. A single selection is cleared on going to another directory,
   * while a multiple selection is kept, like the selected assets, so folders can be picked from
   * anywhere.
   * @type {string[]}
   */
  let selectedSubfolderPaths = $state([]);
  let showNewFolderDialog = $state(false);
  /** @type {Asset[]} */
  let droppedAssets = $state([]);
  /**
   * Unsaved image being edited in the Edit Image dialog.
   * @type {Asset | undefined}
   */
  let editingAsset = $state.raw();
  let showEditImageDialog = $state(false);
  /** Whether the edited image is taking the place of the original. */
  let replacingEditedAsset = $state(false);
  /** @type {HTMLElement | undefined} */
  let contentPane = $state();
  /** @type {FilePicker | undefined} */
  let filePicker = $state();
  /** @type {SelectedResource[]} */
  let selectedResources = $state([]);
  /** @type {ExternalAssetsPanel | undefined} */
  let externalAssetsPanel = $state();
  /** Whether the pending files have been rejected, as the location offered can’t take them. */
  let pendingFilesRejected = $state(false);
  /** Whether the file at the URL entered is being retrieved. */
  let retrieving = $state(false);
  /**
   * Why the file at the URL entered couldn’t be retrieved, if it couldn’t.
   * @type {URLRetrievalError | undefined}
   */
  let retrievalError = $state();
  /**
   * Controller to cancel the retrieval in progress, if any.
   * @type {AbortController | undefined}
   */
  let retrievalController = undefined;

  /**
   * View of the asset list, given to the view switcher, which is only rendered once it’s set.
   */
  const currentView = /** @type {{ current: SelectAssetsView }} */ (selectAssetsView);

  const title = $derived(
    selectFolder
      ? _('assets_dialog.title.folder')
      : kind === 'image'
        ? _('assets_dialog.title.image')
        : _('assets_dialog.title.file'),
  );
  const searchTerms = $derived(normalize(rawSearchTerms));
  const isDefaultLibraryEnabled = $derived(
    getMediaLibraryOptions({ fieldConfig }) !== false &&
      Object.values(assetLibraryFolderMap).some((entry) => isFolderOffered(entry, selectFolder)),
  );
  /** Whether the URL input is offered. A folder can only be picked from the repository. */
  const showURLInput = $derived(canEnterURL && !selectFolder);
  /** Cloud storage services offered in the dialog. */
  const cloudServiceEntries = $derived(selectFolder ? [] : enabledCloudServiceEntries);
  const enabledStockAssetProviderEntries = $derived(
    getStockAssetProviderEntries({ fieldConfig, selectFolder, isDefaultLibraryEnabled }),
  );
  const enabledExternalServiceEntries = $derived(
    [...cloudServiceEntries, ...enabledStockAssetProviderEntries].sort(sortServicesByName),
  );
  /** Names of the media libraries marked with the `default` option, in order of precedence. */
  const preferredLibraryNames = $derived(getPreferredLibraryNames(fieldConfig));
  /**
   * Location a file retrieved from the URL entered goes to, the same as a file dropped on the
   * field. Retrieving isn’t offered without one.
   */
  const retrievalLibraryName = $derived(
    getRetrievalLibraryName({
      assetLibraryFolderMap,
      isDefaultLibraryEnabled,
      cloudServiceEntries: enabledCloudServiceEntries,
      preferredLibraryNames,
    }),
  );
  /**
   * Name of the selected location: the first location marked with the `default` option that’s
   * offered, or else the first location offered, until the user picks another, and again whenever
   * the locations offered change.
   */
  let libraryName = $derived(
    getInitialLibraryName({
      assetLibraryFolderMap,
      isDefaultLibraryEnabled,
      selectFolder,
      // The files are taken over by the location, so their removal doesn’t change it
      hasPendingFiles: untrack(() => !!pendingFiles.length),
      cloudServiceEntries,
      externalServiceEntries: enabledExternalServiceEntries,
      preferredLibraryNames,
    }),
  );
  /** Key of the selected repository folder in the folder map, if one is selected. */
  const selectedFolderKey = $derived(getDefaultLibraryFolderKey(libraryName));
  const isDefaultLibrary = $derived(selectedFolderKey !== undefined);
  const selectedFolder = $derived(
    selectedFolderKey === undefined ? undefined : assetLibraryFolderMap[selectedFolderKey].folder,
  );
  const slugificationEnabled = $derived(
    getDefaultMediaLibraryOptions({ fieldConfig }).config.slugify_filename,
  );
  // Existing files are limited to the accepted types, while the files dropped or picked here are
  // only checked once inserted and processed, as a transformation can change their format
  const assetListing = createFolderAssetListing(
    /**
     * Get the listing options.
     * @returns {FolderAssetListingOptions} Options.
     */
    () => ({
      draft,
      folder: selectedFolder,
      locale,
      kind,
      accept,
      slugificationEnabled,
      droppedAssets,
    }),
  );
  const targetFolderPath = $derived(assetListing.targetFolderPath);
  const listedAssets = $derived(assetListing.listedAssets);
  /**
   * Whether the selected folder is browsed by subfolder, like in the Asset Library. A search looks
   * through the whole folder instead, listing the matches with their paths.
   */
  const browsingSubfolders = $derived(
    hasFixedPath(selectedFolder) && targetFolderPath !== undefined && !searchTerms,
  );
  /** Path of the directory being browsed, which is where uploaded files go. */
  const browsedPath = $derived(createPath([targetFolderPath, subfolderPath]));
  /**
   * Whether the directory being browsed is, or is below, a folder the CMS itself is usually served
   * from, such as `admin`, whose files are read-only. Nothing can be uploaded or created there.
   */
  const browsingCmsFolder = $derived(isDefaultLibrary && isCmsFolderPath(browsedPath));
  /**
   * Whether nothing can be uploaded to the directory being browsed: one the CMS is served from, or
   * one in a read-only folder, such as a read-only asset collection offered to every field.
   */
  const uploadDisabled = $derived(browsingCmsFolder || !!selectedFolder?.readonly);
  /**
   * Folder a file uploaded here goes to instead of the directory being browsed: the field’s folder
   * with template tags, like `{{media_folder}}/{{year}}/{{month}}`, while the root of Global Assets
   * that lists its assets is browsed. Not when a folder is to be picked, as nothing is uploaded, or
   * when nothing can be uploaded here.
   */
  const redirectedUploadFolder = $derived(
    selectFolder || uploadDisabled
      ? undefined
      : getRedirectedUploadFolder({
          assetLibraryFolderMap,
          folderKey: selectedFolderKey,
          subfolderPath,
        }),
  );
  // The assets in that folder, which a file uploaded there could replace, as with a file dropped
  // on the field. The draft’s files are only read while files can go there, as the dialog stays
  // mounted while closed
  const redirectedUploadListing = createFolderAssetListing(
    /**
     * Get the listing options.
     * @returns {FolderAssetListingOptions} Options.
     */
    () => ({
      draft: open && redirectedUploadFolder ? draft : undefined,
      folder: redirectedUploadFolder,
      locale,
      kind,
      accept,
      slugificationEnabled,
    }),
  );
  /** Public path of that folder, resolved for the entry, to tell the user where files go. */
  const redirectedUploadPath = $derived(
    redirectedUploadFolder && draft
      ? getResolvedFolderPublicPath({ draft, folder: redirectedUploadFolder })
      : '',
  );
  /**
   * Assets right in the browsed directory. Dropped files go there, even during a search, so only
   * these can be replaced by one.
   */
  const browsedDirAssets = $derived(
    listedAssets.filter(({ path }) => getDirName(path) === browsedPath),
  );
  /** Where a file uploaded here goes, and the listed assets it could replace. */
  const uploadTarget = $derived(
    getUploadTarget({
      selectedFolder,
      redirectedFolder: redirectedUploadFolder,
      browsedDirAssets,
      redirectedFolderAssets: redirectedUploadListing.listedAssets,
    }),
  );
  /** Assets shown in the panel: those right in the browsed directory, or every asset listed. */
  const panelAssets = $derived(browsingSubfolders ? browsedDirAssets : listedAssets);
  const subfolders = $derived(
    browsingSubfolders ? getSubfolders({ dirPath: browsedPath, assets: listedAssets }) : [],
  );
  /**
   * Names already taken in the browsed directory, which a new folder can’t be given, including the
   * names of the folders leading to another asset folder nested in it.
   */
  const takenNames = $derived(
    getTakenNames({
      subfolders,
      fileNames: panelAssets.map(({ name }) => name),
      // Only read by the new folder dialog, which is there while subfolders are browsed
      dirPath: browsedPath,
    }),
  );
  /** Label of the selected folder, at the start of the breadcrumb. */
  const selectedFolderLabel = $derived(
    selectedFolder?.label || _(`assets_dialog.folder.${selectedFolderKey}`),
  );
  const isEnabledMediaService = $derived(
    enabledStockAssetProviderEntries.some(
      ([serviceId, { authType }]) =>
        serviceId === libraryName && (authType === 'none' || !!getApiKey(libraryName)),
    ),
  );
  const isCloudLibrary = $derived(
    cloudServiceEntries.map(([serviceId]) => serviceId).includes(libraryName),
  );
  /** Whether the selected cloud storage service provides its own widget, like Cloudinary. */
  const isWidgetLibrary = $derived(
    cloudServiceEntries.some(
      ([serviceId, { authType }]) => serviceId === libraryName && authType === 'widget',
    ),
  );
  /** Field configuration for the selected service, with its `prefix` option filled, if any. */
  const filledPrefix = $derived(
    fillLibraryPrefix({
      serviceId: /** @type {keyof MediaLibraries} */ (libraryName),
      fieldConfig,
      draft,
      locale,
    }),
  );
  /** Whether the files on the selected cloud storage service can be browsed and uploaded here. */
  const canBrowseCloudLibrary = $derived(
    isCloudLibrary && !isWidgetLibrary && !filledPrefix.unresolved,
  );
  const isStockLibrary = $derived(
    enabledStockAssetProviderEntries
      .map(([serviceId]) => serviceId)
      .includes(/** @type {any} */ (libraryName)),
  );
  /**
   * Public paths of the folders to be picked: the selected subfolders, or the directory being
   * browsed. Empty unless a folder is to be picked from a folder that can be browsed.
   */
  const pickedFolderPublicPaths = $derived(
    getPickedFolderPublicPaths({
      selectFolder,
      browsingSubfolders,
      folder: selectedFolder,
      basePath: targetFolderPath,
      subfolderPath,
      selectedSubfolderPaths,
    }),
  );

  /**
   * Select or deselect a subfolder when a folder is to be picked.
   * @param {AssetSubfolder} subfolder Subfolder.
   * @param {boolean} selected Whether the subfolder is now selected.
   */
  const onSelectSubfolder = ({ path }, selected) => {
    const otherPaths = selectedSubfolderPaths.filter((p) => p !== path);

    // The list box reports the folder that loses a single selection after the one that gets it, if
    // it comes later in the list, so only the given folder is removed on deselection
    selectedSubfolderPaths = selected ? [...(multiple ? otherPaths : []), path] : otherPaths;
  };

  /**
   * Go to another directory within the selected folder, clearing a single subfolder selection.
   * @param {string} path Subfolder path relative to the selected folder. Empty for its root.
   */
  const navigate = (path) => {
    subfolderPath = path;

    if (!multiple) {
      selectedSubfolderPaths = [];
    }
  };

  /**
   * Process a dropped file.
   * @param {File} file File to be processed.
   * @param {boolean} replace Whether the file replaces an existing asset with the same name.
   * @returns {Promise<{ asset: Asset, replace: boolean }>} Asset for the file, which is the one
   * already pending upload if the same file is, and whether it replaces an existing asset.
   */
  const processFile = async (file, replace) => {
    const sha = await getGitHash(file);
    // The file is listed in the directory being browsed, but saved to the redirected folder if any
    const { folder } = uploadTarget;

    const pendingAsset = findSameUnsavedAsset({
      sha,
      folder,
      unsavedAssets: assetListing.unsavedAssets,
    });

    if (pendingAsset) {
      // The pending file is selected rather than listed twice, and keeps its own way of saving
      return { asset: pendingAsset, replace: !!pendingAsset.replace };
    }

    const asset = await convertFileItemToAsset({
      file,
      folder,
      targetFolderPath,
      // The file goes to the subfolder being browsed, or the one the search started from
      subfolderPath,
      replace,
    });

    droppedAssets.push(asset);

    return { asset, replace };
  };

  /**
   * Handle dropped files.
   * @param {File[]} files File list.
   */
  const onDrop = async (files) => {
    // The files in a read-only folder, or one the CMS itself is served from, can’t be changed. The
    // drop zone and the Upload button are disabled there, so this is only a safeguard
    /* v8 ignore next 3 -- unreachable, as explained above */
    if (uploadDisabled) {
      return;
    }

    const replace = await checkDuplicates({ files, listedAssets: uploadTarget.clashCandidates });

    if (replace === undefined) {
      // User cancelled the dialog
      return;
    }

    selectedResources = getDroppedResources(
      await processUniqueFiles(files, (file) => processFile(file, replace)),
    );
  };

  /**
   * List the edited image and select it.
   * @param {File} file Edited image.
   */
  const onImageEdited = async (file) => {
    const asset = /** @type {Asset} */ (editingAsset);

    replacingEditedAsset = true;

    /** @type {Asset} */
    let editedAsset;

    try {
      editedAsset = await createEditedAsset({ asset, file, droppedAssets });
    } finally {
      replacingEditedAsset = false;
    }

    // The dialog has been closed in the meantime, and the dropped files are gone
    if (!open) {
      revokeBlobURLIfNeeded(editedAsset.blobURL);

      return;
    }

    // Other files may have been dropped in the meantime
    const assets = getDroppedAssetsWithEdited({ droppedAssets, asset, editedAsset });

    if (assets.length === droppedAssets.length) {
      // The original has been replaced
      revokeBlobURLIfNeeded(asset.blobURL);
    }

    droppedAssets = assets;
    selectedResources = getSelectionWithEditedAsset({
      resources: selectedResources,
      asset,
      editedAsset,
      multiple,
    });

    // The focus is on the Edit button of the original, which may be gone
    keepFocusIn(/** @type {HTMLElement} */ (contentPane));
  };

  /**
   * Cancel the retrieval in progress, if any, and clear the result of the last one.
   */
  const resetRetrieval = () => {
    retrievalController?.abort();
    retrievalController = undefined;
    retrieving = false;
    retrievalError = undefined;
  };

  /**
   * Retrieve the file at the URL entered and store it where a file dropped on the field goes: add
   * it to the field’s default folder and select it, or upload it to the cloud storage service. If
   * it can’t be retrieved, typically because the server doesn’t allow cross-origin requests, tell
   * the user why; the URL can still be inserted as is.
   */
  const retrieveURL = async () => {
    const destination = retrievalLibraryName;

    /* v8 ignore next 3 -- the button is only shown with a destination */
    if (!destination) {
      return;
    }

    resetRetrieval();

    const controller = new AbortController();

    retrievalController = controller;
    retrieving = true;

    const { file, error } = await retrieveFileFromURL({
      url: enteredURL,
      kind,
      maxSize: getDefaultMediaLibraryOptions({ fieldConfig }).config.max_file_size,
      signal: controller.signal,
    });

    // The URL or the location has been changed, or the dialog closed, in the meantime
    if (controller.signal.aborted) {
      return;
    }

    retrievalController = undefined;
    retrieving = false;

    if (!file) {
      retrievalError = error;

      return;
    }

    libraryName = destination;
    subfolderPath = '';
    selectedSubfolderPaths = [];
    selectedResources = [];

    if (getDefaultLibraryFolderKey(destination) !== undefined) {
      await onDrop([file]);

      // The user declined to replace an existing file with the same name, so the URL entered is
      // selected again, to be inserted as is or retrieved under another name later
      if (!selectedResources.length) {
        libraryName = 'enter-url';
        selectedResources = getLocationResources({ libraryName, enteredURL });
      }
    } else {
      // The cloud storage service’s panel uploads the file once it can, and selects it
      pendingFiles = [file];
    }
  };

  /**
   * Reset all the values.
   */
  const resetValues = () => {
    resetRetrieval();
    enteredURL = '';
    rawSearchTerms = '';
    subfolderPath = '';
    selectedSubfolderPaths = [];
    // The blob URLs of dropped files belong to the dialog, since the field takes the file itself on
    // Insert
    droppedAssets.forEach((asset) => revokeBlobURLIfNeeded(asset.blobURL));
    droppedAssets = [];
    assetListing.reset();
    redirectedUploadListing.reset();
    selectedResources = [];
    // Files that couldn’t be uploaded mustn’t go up the next time the dialog is opened
    pendingFiles = [];
  };

  /**
   * Handle the OK button click.
   */
  const onOk = () => {
    if (selectFolder) {
      /* v8 ignore next 3 -- the Select button is disabled until a folder is browsed */
      if (!pickedFolderPublicPaths.length) {
        return;
      }

      onSelect?.(pickedFolderPublicPaths.map((folderPath) => ({ folderPath })));

      return;
    }

    /* v8 ignore next 3 -- the Insert button is disabled until something is selected */
    if (!selectedResources.length) {
      return;
    }

    // A stock asset service may need to know which of its assets have been used
    externalAssetsPanel?.trackDownloads();
    onSelect?.(getInsertedResources({ resources: selectedResources, targetFolderPath }));
  };

  /**
   * Insert the files picked in a cloud storage service’s own widget, like Cloudinary’s, and close
   * the dialog.
   * @param {SelectedResource[]} resources Picked files.
   */
  const onWidgetSelect = (resources) => {
    selectedResources = resources;
    onOk();
    open = false;
  };

  $effect(() => {
    if (!showContentOverlay.current) {
      open = false;
      showEditImageDialog = false;
    }
  });

  // Take the pending files (e.g. dropped on the file editor) to a cloud storage service: upload
  // them once its panel can take them, select one that can, or report that none can
  $effect(() => {
    const action = getPendingUploadAction({
      open,
      pendingFileCount: pendingFiles.length,
      libraryName,
      cloudServiceEntries,
      canUpload: !!externalAssetsPanel?.canUpload(),
      preferredLibraryNames,
    });

    if (action.type === 'upload') {
      // The panel is there, as it says it can upload
      /** @type {ExternalAssetsPanel} */ (externalAssetsPanel).uploadFiles(pendingFiles);
      pendingFiles = [];
    } else if (action.type === 'switch') {
      libraryName = action.serviceId;
    } else if (action.type === 'reject') {
      pendingFiles = [];
      pendingFilesRejected = true;
    }
  });
</script>

{#snippet headerItems()}
  {#if isDefaultLibrary || canBrowseCloudLibrary || (isStockLibrary && libraryName !== 'picsum')}
    {#if selectAssetsView.current}
      <ViewSwitcher {currentView} aria-controls="select-assets-grid" />
    {/if}
    <!-- A search lists matching files rather than folders, so it’s not offered for a folder -->
    {#if !selectFolder}
      <SearchBar
        dir="auto"
        flex={env.isSmallScreen}
        bind:value={rawSearchTerms}
        debounce={!isDefaultLibrary}
        disabled={selectedResources.some((r) => r.file)}
        ariaLabel={_(`assets_dialog.search_for_${kind ?? 'file'}`)}
      />
    {/if}
  {/if}
  {#if browsingSubfolders}
    <!--
      Creating a folder commits straight to the configured branch rather than going through
      review, so it’s not something an Open Authoring contributor or a user who can’t push to the
      branch can do, nor anyone within a read-only folder or while the Asset Library is read-only
    -->
    <NewFolderButton
      floating={false}
      disabled={assetsLocked.current || uploadDisabled}
      onclick={() => {
        showNewFolderDialog = true;
      }}
    />
  {:else if isCloudLibrary && externalAssetsPanel?.canCreateFolder()}
    <!-- A folder on a cloud storage service is created by the service, not committed -->
    <NewFolderButton
      floating={false}
      onclick={() => {
        externalAssetsPanel?.showNewFolderDialog();
      }}
    />
  {/if}
  {#if !selectFolder && (isDefaultLibrary || canBrowseCloudLibrary)}
    <!-- A cloud storage service takes files once the user has provided the credentials -->
    <Button
      variant="primary"
      label={_('upload')}
      disabled={uploadDisabled || (isCloudLibrary && !externalAssetsPanel?.canUpload())}
      onclick={() => {
        filePicker?.open();
      }}
    >
      {#snippet startIcon()}
        <Icon name="cloud_upload" />
      {/snippet}
    </Button>
  {/if}
{/snippet}

<Dialog
  {title}
  size="x-large"
  okLabel={selectFolder ? _('select') : _('insert')}
  okDisabled={selectFolder
    ? !pickedFolderPublicPaths.length
    : !selectedResources.length || !!editingAsset || replacingEditedAsset}
  focusInput={false}
  bind:open
  {onOk}
  onClose={() => {
    resetValues();
    onClose?.();
  }}
>
  {#snippet headerExtra()}
    {#if !env.isSmallScreen}
      {@render headerItems()}
    {/if}
  {/snippet}
  {#snippet footerExtra()}
    {#if pickedFolderPublicPaths.length}
      <div role="status" class="selected-folder" dir="auto">
        {#if pickedFolderPublicPaths.length === 1}
          {_('assets_dialog.selected_folder', { values: { path: pickedFolderPublicPaths[0] } })}
        {:else}
          {_('assets_dialog.selected_folders', {
            values: { count: pickedFolderPublicPaths.length },
          })}
        {/if}
      </div>
    {/if}
    {#if redirectedUploadPath}
      <div role="status" class="upload-destination" dir="auto">
        {_('assets_dialog.upload_destination', { values: { path: redirectedUploadPath } })}
      </div>
    {/if}
    {#if isEnabledMediaService}
      {@const { showServiceLink, serviceLabel, serviceURL } =
        allStockAssetProviders[/** @type {StockAssetProviderName} */ (libraryName)]}
      {#if showServiceLink}
        <a href={serviceURL} class="service-link">
          {_('prefs.media.stock_photos.credit', { values: { service: serviceLabel } })}
        </a>
      {/if}
    {/if}
  {/snippet}
  <div role="none" class="wrapper">
    <div role="none" class="nav">
      <LocationSelector
        {libraryName}
        {assetLibraryFolderMap}
        showRepository={isDefaultLibraryEnabled}
        {selectFolder}
        {cloudServiceEntries}
        {showURLInput}
        stockAssetProviderEntries={enabledStockAssetProviderEntries}
        controlsId="{elementIdPrefix}-content-pane"
        onChange={(name) => {
          libraryName = name;
          resetRetrieval();
          // Files dropped on the field were meant for the location first offered
          pendingFiles = [];
          subfolderPath = '';
          selectedSubfolderPaths = [];
          // The URL entered earlier is still in the text box, so it’s selected again
          selectedResources = getLocationResources({ libraryName, enteredURL });
        }}
      />
      {#if env.isSmallScreen}
        <div role="none" class="filter-tools">
          {@render headerItems()}
        </div>
      {/if}
    </div>
    <!-- The focus is kept here while the folders being browsed are replaced -->
    <div
      role="none"
      id="{elementIdPrefix}-content-pane"
      class="content-pane"
      data-focus-scope
      bind:this={contentPane}
    >
      {#if isDefaultLibrary && selectedFolder}
        <InternalAssetsPanel
          {accept}
          {multiple}
          {kind}
          {selectFolder}
          {uploadDisabled}
          assets={selectFolder ? [] : panelAssets}
          bind:selectedResources
          {searchTerms}
          basePath={browsingSubfolders ? browsedPath : selectedFolder.internalPath}
          folderLabel={selectedFolderLabel}
          subfolderPath={browsingSubfolders ? subfolderPath : ''}
          {subfolders}
          onDrop={({ files }) => {
            onDrop(files);
          }}
          {selectedSubfolderPaths}
          onSelectSubfolder={selectFolder ? onSelectSubfolder : undefined}
          onNavigate={navigate}
          onEdit={(asset) => {
            // The image edited just before has yet to be taken over while its dialog is closing
            if (!editingAsset && !replacingEditedAsset) {
              editingAsset = asset;
              showEditImageDialog = true;
            }
          }}
          onOpenSubfolder={({ path }) => {
            navigate(getRelativePath(path, /** @type {string} */ (targetFolderPath)));
          }}
        />
      {/if}
      {#if showURLInput && libraryName === 'enter-url'}
        <EmptyState>
          <div role="none" id="{elementIdPrefix}-url-label">
            {kind === 'image'
              ? _('assets_dialog.enter_image_url')
              : _('assets_dialog.enter_file_url')}
          </div>
          <TextInput
            dir="ltr"
            bind:value={enteredURL}
            flex
            aria-labelledby="{elementIdPrefix}-url-label"
            oninput={() => {
              resetRetrieval();
              selectedResources = getLocationResources({ libraryName, enteredURL });
            }}
          />
          {#if retrievalLibraryName}
            <div role="none" class="retrieval">
              <Button
                variant="tertiary"
                label={_('assets_dialog.retrieve_url')}
                disabled={retrieving || !isRetrievableURL(enteredURL)}
                onclick={retrieveURL}
              />
              <div role="status" class="retrieval-status">
                {#if retrieving}
                  {_('assets_dialog.retrieving_url')}
                {/if}
              </div>
              {#if retrievalError}
                {@const key = getRetrievalErrorKey(retrievalError, kind)}
                <Alert status="error">
                  {_(`assets_dialog.retrieve_url_error.${key}`)}
                </Alert>
              {/if}
            </div>
          {/if}
        </EmptyState>
      {/if}
      {#each enabledExternalServiceEntries as [serviceId, serviceProps] (serviceId)}
        {#if serviceProps.authType === 'widget'}
          <WidgetPanel
            {serviceId}
            {kind}
            {fieldConfig}
            {multiple}
            hidden={libraryName !== serviceId}
            onSelect={onWidgetSelect}
          />
        {:else if libraryName === serviceId && filledPrefix.unresolved}
          <EmptyState>
            <span role="alert">{_('assets_dialog.prefix_unresolved')}</span>
          </EmptyState>
        {:else if libraryName === serviceId}
          <ExternalAssetsPanel
            {kind}
            fieldConfig={filledPrefix.fieldConfig}
            {draft}
            {multiple}
            {searchTerms}
            {serviceProps}
            gridId="select-assets-grid"
            bind:selectedResources
            bind:this={externalAssetsPanel}
          />
        {/if}
      {/each}
    </div>
  </div>
</Dialog>

{#if browsingSubfolders}
  <CreateSubfolderDialog bind:open={showNewFolderDialog} dirPath={browsedPath} {takenNames} />
{/if}

<EditImageDialog
  bind:open={showEditImageDialog}
  blob={editingAsset?.file}
  name={editingAsset?.name ?? ''}
  onSave={onImageEdited}
  onClose={() => {
    editingAsset = undefined;
  }}
/>

<Toast bind:show={pendingFilesRejected}>
  <Alert status="error">{_('uploading_files_failed')}</Alert>
</Toast>

<FilePicker
  bind:this={filePicker}
  {accept}
  {multiple}
  onSelect={({ files }) => {
    if (isCloudLibrary) {
      externalAssetsPanel?.uploadFiles(files);
    } else {
      onDrop(files);
    }
  }}
/>

<style>
  .wrapper {
    display: flex;
    gap: 16px;
    height: 60dvh;
    max-height: 800px;
    --tile-padding: 4px;

    @media (width < 768px) {
      flex-direction: column;
      overflow: hidden;
      height: 72dvh;
    }

    .nav {
      flex: none;
      display: flex;
      gap: 4px;

      @media (width < 768px) {
        flex-direction: column;
      }
    }

    :global {
      .listbox {
        flex: none;
        background-color: transparent;

        .option button .icon:not(.check) {
          display: block;
        }
      }
    }

    .content-pane {
      overflow: auto;
      flex: auto;
    }
  }

  .service-link,
  .selected-folder,
  .upload-destination {
    font-size: var(--sui-font-size-small);
  }

  .selected-folder,
  .upload-destination {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .retrieval {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .retrieval-status {
    font-size: var(--sui-font-size-small);
  }

  .filter-tools {
    display: flex;
    gap: 8px;
  }
</style>
