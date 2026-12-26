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
    Toast,
  } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import EditUnsavedImageDialog from '$lib/components/assets/browser/edit-unsaved-image-dialog.svelte';
  import EnterUrlPanel from '$lib/components/assets/browser/enter-url-panel.svelte';
  import ExternalAssetsPanel from '$lib/components/assets/browser/external-assets-panel.svelte';
  import InternalAssetsPanel from '$lib/components/assets/browser/internal-assets-panel.svelte';
  import LocationSelector from '$lib/components/assets/browser/location-selector.svelte';
  import WidgetPanel from '$lib/components/assets/browser/widget-panel.svelte';
  import YouTubePanel from '$lib/components/assets/browser/youtube-panel.svelte';
  import CreateSubfolderDialog from '$lib/components/assets/list/create-subfolder-dialog.svelte';
  import NewFolderButton from '$lib/components/assets/list/new-folder-button.svelte';
  import ImageCreationPanel from '$lib/components/assets/shared/image-creation-panel-loader.svelte';
  import ViewSwitcher from '$lib/components/common/page-toolbar/view-switcher.svelte';
  import { keepFocusIn } from '$lib/services/app/focus';
  import { createFolderBrowser } from '$lib/services/assets/browser/folder-browser.svelte';
  import {
    createLocations,
    getDefaultLibraryFolderKey,
  } from '$lib/services/assets/browser/locations.svelte';
  import { createNewFileStore } from '$lib/services/assets/browser/new-file-store.svelte';
  import { getPendingUploadAction } from '$lib/services/assets/browser/pending-uploads';
  import {
    getInsertedResources,
    getLocationResources,
    getSelectionWithEditedAsset,
  } from '$lib/services/assets/browser/selection.svelte';
  import { getUploadOptions } from '$lib/services/assets/external/data';
  import { assetsLocked } from '$lib/services/assets/folders';
  import { getRelativePath } from '$lib/services/assets/subfolders';
  import { selectAssetsView, showContentOverlay } from '$lib/services/contents/editor';
  import { checkDuplicates } from '$lib/services/contents/fields/file/duplicates.svelte';
  import {
    getAcceptedFileTypes,
    getDefaultMediaLibraryOptions,
  } from '$lib/services/integrations/media-libraries/default';
  import { allStockAssetProviders } from '$lib/services/integrations/media-libraries/stock';
  import { getYouTubeOptions } from '$lib/services/integrations/media-libraries/youtube';
  import { normalize } from '$lib/services/search/util';
  import { env } from '$lib/services/user/env.svelte';
  import { parseYouTubeVideo } from '$lib/services/utils/media/video/youtube';

  /**
   * @import {
   * Asset,
   * AssetLibraryFolderMap,
   * EntryDraft,
   * InternalLocaleCode,
   * MediaLibraryAssetKind,
   * MediaLibraryService,
   * SelectAssetsView,
   * SelectedResource,
   * } from '$lib/types/private';
   * @import { MediaField, StockAssetProviderName } from '$lib/types/public';
   * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
   * @import { LocationsOptions } from '$lib/services/assets/browser/locations.svelte';
   * @import { FolderBrowserOptions } from '$lib/services/assets/browser/folder-browser.svelte';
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
    accept = getAcceptedFileTypes({ kind, transformations: undefined }),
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
  let showNewFolderDialog = $state(false);
  /** @type {EditUnsavedImageDialog | undefined} */
  let editImageDialog = $state();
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

  /**
   * View of the asset list, given to the view switcher, which is only rendered once it’s set.
   */
  const currentView = /** @type {{ current: SelectAssetsView }} */ (selectAssetsView);

  const title = $derived(
    selectFolder ? _('assets_dialog.title.folder') : _(`assets_dialog.title.${kind ?? 'file'}`),
  );
  const searchTerms = $derived(normalize(rawSearchTerms));
  /**
   * Milliseconds to wait after the last key before searching an external service. The default of
   * the search bar, 300, is shorter than the pause a slow typist makes between keys, so each letter
   * would send a request, which counts toward the API usage limit.
   */
  const externalSearchDelay = 600;
  /** Whether the URL input is offered. A folder can only be picked from the repository. */
  const showURLInput = $derived(canEnterURL && !selectFolder);
  const youtubeOptions = $derived(getYouTubeOptions({ fieldConfig }));
  /** Whether YouTube is offered, along with the URL input, for a Video field. */
  const showYouTube = $derived(showURLInput && kind === 'video' && youtubeOptions.enabled);
  const locations = createLocations(
    /**
     * Get the options of the locations.
     * @returns {LocationsOptions} Options.
     */
    () => ({
      assetLibraryFolderMap,
      enabledCloudServiceEntries,
      fieldConfig,
      draft,
      locale,
      kind,
      selectFolder,
      hasPendingFiles: !!pendingFiles.length,
      youtube: showYouTube,
    }),
  );
  const {
    current: libraryName,
    cloudServiceEntries,
    preferredNames,
    newFileLocationName,
    folderKey: selectedFolderKey,
    isCloud: isCloudLibrary,
    canBrowseCloud: canBrowseCloudLibrary,
    isStock: isStockLibrary,
    filledPrefix,
  } = $derived(locations);
  const isDefaultLibrary = $derived(selectedFolderKey !== undefined);
  const { config: libraryConfig } = $derived(getDefaultMediaLibraryOptions({ fieldConfig }));
  /**
   * Options of the media library an image created here goes to. They’re only read while a panel to
   * create one is rendered, which isn’t offered without a location to store it.
   */
  const newImageOptions = $derived(
    getUploadOptions({
      external:
        getDefaultLibraryFolderKey(/** @type {string} */ (newFileLocationName)) === undefined,
      fieldConfig,
    }),
  );
  const folderBrowser = createFolderBrowser(
    /**
     * Get the options of the folder browser.
     * @returns {FolderBrowserOptions} Options.
     */
    () => ({
      open,
      assetLibraryFolderMap,
      folderKey: selectedFolderKey,
      draft,
      locale,
      kind,
      accept,
      slugificationEnabled: libraryConfig.slugify_filename,
      searchTerms,
      multiple,
      selectFolder,
    }),
  );
  const {
    folder: selectedFolder,
    folderPath,
    browsingSubfolders,
    browsedPath,
    uploadDisabled,
    pickedPublicPaths,
    redirectedUploadPath,
  } = $derived(folderBrowser);
  /** Label of the selected folder, at the start of the breadcrumb. */
  const selectedFolderLabel = $derived(
    selectedFolder?.label || _(`assets_dialog.folder.${selectedFolderKey}`),
  );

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

    const replace = await checkDuplicates({ files, listedAssets: folderBrowser.clashCandidates });

    // The user declined to choose, or this dialog has been closed in the meantime
    if (replace === undefined || !open) {
      return;
    }

    selectedResources = await folderBrowser.addFiles(files, replace);
  };

  /**
   * Keep the focus in the content pane, unless the dialog has been closed in the meantime.
   */
  const keepFocusInPane = () => {
    /* v8 ignore next -- it’s only gone for a moment, before the values are reset */
    if (contentPane) {
      keepFocusIn(contentPane);
    }
  };

  /**
   * List the edited image and select it.
   * @param {Asset} asset Original asset.
   * @param {File} file Edited image.
   * @param {ImageEdit} edit What has been done to the image.
   */
  const onImageEdited = async (asset, file, edit) => {
    const editedAsset = await folderBrowser.addEditedImage(asset, file, edit);

    // The dialog has been closed in the meantime
    if (!editedAsset) {
      return;
    }

    selectedResources = getSelectionWithEditedAsset({
      resources: selectedResources,
      asset,
      editedAsset,
      multiple,
    });

    // The focus is on the Edit button of the original, which may be gone
    keepFocusInPane();
  };

  const newFileStore = createNewFileStore({
    locations,
    /**
     * Clear what belongs to the location the file comes from.
     */
    onLeave: () => {
      folderBrowser.goToRoot();
      // The terms searched for earlier would hide the file
      rawSearchTerms = '';
      selectedResources = [];
    },
    /**
     * Add the file to the selected folder, and select it.
     * @param {File} file File.
     * @returns {Promise<boolean>} Whether the file has been added.
     */
    addFile: async (file) => {
      await onDrop([file]);

      return !!selectedResources.length;
    },
    /**
     * Have the file uploaded once the cloud storage service’s panel can take it.
     * @param {File} file File.
     */
    queueFile: (file) => {
      pendingFiles = [file];
    },
    /**
     * Select the URL entered again, if any, to be inserted as is.
     */
    onReturn: () => {
      selectedResources = getLocationResources({ libraryName, enteredURL });
    },
    onSettle: keepFocusInPane,
  });

  /**
   * Reset all the values.
   */
  const resetValues = () => {
    // Don’t turn the camera on as soon as the dialog is opened again
    if (locations.creationMethod) {
      locations.reset();
    }

    newFileStore.release();
    enteredURL = '';
    rawSearchTerms = '';
    folderBrowser.reset();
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
      if (!pickedPublicPaths.length) {
        return;
      }

      onSelect?.(pickedPublicPaths.map((path) => ({ folderPath: path })));

      return;
    }

    /* v8 ignore next 3 -- the Insert button is disabled until something is selected */
    if (!selectedResources.length) {
      return;
    }

    onSelect?.(
      getInsertedResources({
        resources: selectedResources,
        targetFolderPath: folderPath,
        youtubeFormat: showYouTube ? youtubeOptions.format : undefined,
      }),
    );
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

  /** Whether the content overlay was shown when last checked. */
  let overlayShown = false;

  // Close along with the content overlay. Only its closing counts, as this can be mounted with the
  // dialog already open, once the chunk it’s in is loaded
  $effect(() => {
    const isShown = showContentOverlay.current;

    untrack(() => {
      if (overlayShown && !isShown) {
        open = false;
        editImageDialog?.close();
      }

      overlayShown = isShown;
    });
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
      preferredLibraryNames: preferredNames,
    });

    if (action.type === 'upload') {
      untrack(() => {
        const files = pendingFiles;
        // The panel is there, as it says it can upload
        const panel = /** @type {ExternalAssetsPanel} */ (externalAssetsPanel);

        pendingFiles = [];
        newFileStore.upload(() => panel.uploadFiles(files));
      });
    } else if (action.type === 'switch') {
      locations.current = action.serviceId;
    } else if (action.type === 'reject') {
      pendingFiles = [];
      pendingFilesRejected = true;
    }
  });
</script>

{#snippet headerItems()}
  {#if isDefaultLibrary || canBrowseCloudLibrary || (isStockLibrary && libraryName !== 'picsum')}
    {#if selectAssetsView.current}
      <!--
        This refers to the content pane rather than the asset list, which isn’t always there, e.g.
        while the assets are being loaded or when the folder only has subfolders
      -->
      <ViewSwitcher {currentView} aria-controls="{elementIdPrefix}-content-pane" />
    {/if}
    <!-- A search lists matching files rather than folders, so it’s not offered for a folder -->
    {#if !selectFolder}
      <SearchBar
        dir="auto"
        flex={env.isSmallScreen}
        bind:value={rawSearchTerms}
        debounce={isDefaultLibrary ? false : externalSearchDelay}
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
    ? !pickedPublicPaths.length
    : !selectedResources.length || !!editImageDialog?.isBusy() || !!externalAssetsPanel?.isBusy()}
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
    {#if pickedPublicPaths.length}
      <div role="status" class="selected-folder" dir="auto">
        {#if pickedPublicPaths.length === 1}
          {_('assets_dialog.selected_folder', { values: { path: pickedPublicPaths[0] } })}
        {:else}
          {_('assets_dialog.selected_folders', {
            values: { count: pickedPublicPaths.length },
          })}
        {/if}
      </div>
    {/if}
    {#if redirectedUploadPath}
      <div role="status" class="upload-destination" dir="auto">
        {_('assets_dialog.upload_destination', { values: { path: redirectedUploadPath } })}
      </div>
    {/if}
    {#if locations.isStockReady}
      {const { showServiceLink, serviceLabel, serviceURL } = $derived(
        allStockAssetProviders[/** @type {StockAssetProviderName} */ (libraryName)],
      )}
      {#if showServiceLink}
        <a href={serviceURL} class="service-link">
          {_(`prefs.assets.stock_photos.${kind === 'video' ? 'video_credit' : 'credit'}`, {
            values: { service: serviceLabel },
          })}
        </a>
      {/if}
    {/if}
  {/snippet}
  <div role="none" class="wrapper">
    <div role="none" class="nav">
      <LocationSelector
        {libraryName}
        {assetLibraryFolderMap}
        showRepository={locations.repositoryEnabled}
        {selectFolder}
        {cloudServiceEntries}
        {showURLInput}
        {showYouTube}
        stockAssetProviderEntries={locations.stockProviderEntries}
        imageCreationMethods={locations.creationMethods}
        controlsId="{elementIdPrefix}-content-pane"
        onChange={(name) => {
          locations.current = name;
          // Files dropped on the field were meant for the location first offered
          pendingFiles = [];
          newFileStore.release();
          folderBrowser.goToRoot();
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
          assets={selectFolder ? [] : folderBrowser.assets}
          bind:selectedResources
          {searchTerms}
          basePath={browsingSubfolders ? browsedPath : selectedFolder.internalPath}
          folderLabel={selectedFolderLabel}
          subfolderPath={browsingSubfolders ? folderBrowser.subfolderPath : ''}
          subfolders={folderBrowser.subfolders}
          onDrop={({ files }) => {
            onDrop(files);
          }}
          selectedSubfolderPaths={folderBrowser.selectedSubfolderPaths}
          onSelectSubfolder={selectFolder ? folderBrowser.selectSubfolder : undefined}
          onNavigate={folderBrowser.navigate}
          onEdit={(asset) => {
            editImageDialog?.edit(asset);
          }}
          onOpenSubfolder={({ path }) => {
            folderBrowser.navigate(getRelativePath(path, /** @type {string} */ (folderPath)));
          }}
        />
      {/if}
      {#if showURLInput && libraryName === 'enter-url'}
        <EnterUrlPanel
          bind:url={enteredURL}
          {kind}
          maxSize={libraryConfig.max_file_size}
          onInput={() => {
            selectedResources = getLocationResources({ libraryName, enteredURL });
          }}
          onRetrieve={newFileLocationName && !(showYouTube && parseYouTubeVideo(enteredURL))
            ? newFileStore.store
            : undefined}
        />
      {/if}
      <!-- Only while open, so the next opening starts with an empty input -->
      {#if open && showYouTube && libraryName === 'youtube'}
        <YouTubePanel
          format={youtubeOptions.format}
          {multiple}
          onSelect={(resources) => {
            selectedResources = resources;
          }}
        />
      {/if}
      {#if newFileStore.panelMethod}
        <ImageCreationPanel
          method={newFileStore.panelMethod.name}
          hidden={!locations.creationMethod}
          {accept}
          options={newImageOptions}
          onCreate={newFileStore.store}
        />
      {/if}
      {#each locations.externalServiceEntries as [serviceId, serviceProps] (serviceId)}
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
  <CreateSubfolderDialog
    bind:open={showNewFolderDialog}
    dirPath={browsedPath}
    takenNames={folderBrowser.takenNames}
  />
{/if}

<EditUnsavedImageDialog bind:this={editImageDialog} onSave={onImageEdited} />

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
    font-size: var(--sui-font-size-sm);
  }

  .selected-folder,
  .upload-destination {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .filter-tools {
    display: flex;
    gap: 8px;
  }
</style>
