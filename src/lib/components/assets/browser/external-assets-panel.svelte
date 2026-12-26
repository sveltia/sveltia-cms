<!--
  @component
  Implement a panel that allows searching media files from an external media library and selecting
  one for an image/file entry field.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, EmptyState, Progressbar } from '@sveltia/ui';
  import { onDestroy, onMount } from 'svelte';

  import AssetPath from '$lib/components/assets/browser/asset-path.svelte';
  import PickerBreadcrumb from '$lib/components/assets/browser/picker-breadcrumb.svelte';
  import PlayVideoButton from '$lib/components/assets/browser/play-video-button.svelte';
  import SimpleImageGridItem from '$lib/components/assets/browser/simple-image-grid-item.svelte';
  import SimpleImageGrid from '$lib/components/assets/browser/simple-image-grid.svelte';
  import SubfolderNameDialog from '$lib/components/assets/list/subfolder-name-dialog.svelte';
  import AssetPreview from '$lib/components/assets/shared/asset-preview.svelte';
  import CloudServiceAuth from '$lib/components/assets/shared/cloud-service-auth.svelte';
  import DropZone from '$lib/components/assets/shared/drop-zone.svelte';
  import RejectedFilesAlertDialog from '$lib/components/assets/shared/rejected-files-alert-dialog.svelte';
  import PaneInfobar from '$lib/components/common/pane-infobar.svelte';
  import { getSelectionWithResource } from '$lib/services/assets/browser/selection.svelte';
  import { createVideoDownloads } from '$lib/services/assets/browser/video-downloads.svelte';
  import { runAssetCommit } from '$lib/services/assets/data/commit';
  import { getFetchOptions, mergeUploadedExternalAssets } from '$lib/services/assets/external';
  import {
    fetchExternalAssetBlob,
    getSharedMediaLibraryOptions,
    prepareExternalUploads,
  } from '$lib/services/assets/external/data';
  import { fetchExternalAssetListing } from '$lib/services/assets/external/listing';
  import {
    getExternalAssetsInDir,
    getExternalFolderLabel,
    getExternalSubfolders,
  } from '$lib/services/assets/external/view';
  import { formatSize } from '$lib/services/assets/file-size';
  import { getRelativePath, getTakenNames } from '$lib/services/assets/subfolders';
  import { selectAssetsView } from '$lib/services/contents/editor';
  import { getVideoPreviewURL } from '$lib/services/integrations/media-libraries/stock/video';
  import { env } from '$lib/services/user/env.svelte';
  import { formatShortDuration } from '$lib/services/utils/media/video';
  import { createLatestGuard } from '$lib/services/utils/scheduling';
  import { watch } from '$lib/services/utils/state.svelte';

  /**
   * @import {
   * EntryDraft,
   * ExternalAsset,
   * MediaLibraryAssetKind,
   * MediaLibraryFetchOptions,
   * MediaLibraryService,
   * SelectedResource,
   * } from '$lib/types/private';
   * @import { MediaField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {MediaField} [fieldConfig] File/Image/Video field configuration.
   * @property {EntryDraft | null} [draft] Draft of the entry the files are selected for, whose
   * values fill the `filename_template` option of an uploaded file.
   * @property {MediaLibraryAssetKind} [kind] Asset kind.
   * @property {boolean} [multiple] Whether to allow selecting multiple assets.
   * @property {string} [searchTerms] Search terms for filtering assets.
   * @property {MediaLibraryService} serviceProps Media library service details.
   * @property {string} [gridId] The `id` attribute of the inner listbox.
   * @property {SelectedResource[]} [selectedResources] Selected resources.
   */

  /** @type {Props} */
  let {
    kind,
    fieldConfig = undefined,
    draft = undefined,
    multiple = false,
    searchTerms = '',
    serviceProps,
    gridId = undefined,
    selectedResources = $bindable([]),
  } = $props();

  const {
    serviceType = 'stock_assets',
    serviceId = '',
    serviceLabel = '',
    hotlinking = false,
    authType = 'api_key',
    init,
    list,
    browse,
    search,
    upload,
    createFolder,
  } = $derived(serviceProps);

  // Use the grid view for Picsum as it doesn’t provide description for the assets, and the list
  // view relies on the description to show asset information.
  const viewType = $derived(serviceId === 'picsum' ? 'grid' : selectAssetsView.current?.type);
  const isStockAssets = $derived(serviceType === 'stock_assets');
  const allMediaLibraryOptions = $derived(getSharedMediaLibraryOptions(fieldConfig));
  /* v8 ignore start -- only read to report a file exceeding the configured size */
  const maxSize = $derived(allMediaLibraryOptions.max_file_size);
  /* v8 ignore stop */

  let hasConfig = $state(true);
  let hasAuthInfo = $state(false);
  let apiKey = $state('');
  let userName = $state('');
  let password = $state('');
  /**
   * Assets listed by the service. Only ever replaced as a whole, so the list, which can run to
   * thousands of files on a cloud storage service, isn’t wrapped in a deep proxy.
   * @type {ExternalAsset[] | null}
   */
  let listedAssets = $state.raw(null);
  /**
   * Paths of the empty folders on a service with folder support, each kept by a placeholder.
   * @type {string[]}
   */
  let folders = $state([]);
  /**
   * Path of the folder being browsed on a service with folder support, relative to the configured
   * prefix. Empty at the root.
   */
  let dirPath = $state('');
  /**
   * Whether the listing stopped short of the end, as the service holds more files than are listed
   * at once, so some files are left out.
   */
  let truncated = $state(false);
  let newFolderDialogOpen = $state(false);
  /** Whether the panel is gone, as the user has moved to another location or closed the dialog. */
  let destroyed = false;
  /** @type {string | undefined} */
  let error = $state();
  /**
   * Downloads of the stock videos picked. Unlike {@link error}, their error is shown along with the
   * list, so another one can be picked.
   */
  const videoDownloads = createVideoDownloads(() => ({
    serviceId,
    license: serviceProps.license,
    fieldConfig,
  }));
  /**
   * ID of the stock video being played in place of its poster image. Only one is played at a time.
   * @type {string | undefined}
   */
  let playingId = $state();
  /** Whether the last video couldn’t be played. */
  let playbackFailed = $state(false);
  /** @type {RejectedFilesAlertDialog | undefined} */
  let rejectedFilesAlert = $state();

  /** @type {MediaLibraryFetchOptions} */
  const listFetchOptions = $derived({ kind, fieldConfig, apiKey, userName, password });
  /**
   * Search query. The search terms are shared by all the services in the dialog, so a service that
   * can’t search, like Lorem Picsum, ignores the terms entered for another service.
   */
  const searchQuery = $derived(search ? searchTerms.trim() : '');
  /**
   * Whether the service is browsed folder by folder, like a repository folder in the picker. A
   * search looks through the whole service instead, listing the matches with their paths.
   */
  const browsing = $derived(!!browse && !searchQuery);
  /**
   * Assets shown in the panel: those right in the folder being browsed, or every asset listed.
   * @type {ExternalAsset[]}
   */
  const panelAssets = $derived.by(() => {
    const assets = listedAssets ?? [];

    return browsing ? getExternalAssetsInDir({ dirPath, assets }) : assets;
  });
  const subfolders = $derived(
    browsing ? getExternalSubfolders({ dirPath, assets: listedAssets ?? [], folders }) : [],
  );
  /** Names already taken in the folder being browsed, which a new folder can’t be given. */
  const takenNames = $derived(
    getTakenNames({ subfolders, fileNames: panelAssets.map(({ fileName }) => fileName) }),
  );
  /** The folder being browsed, named after the service at the root. */
  const folderLabel = $derived(getExternalFolderLabel({ dirPath, serviceLabel }));

  /**
   * Guard for {@link getAssets}. A request made earlier, e.g. a search for the terms typed before,
   * can come back after a later one, and its result must not replace the latest one.
   */
  const requestGuard = createLatestGuard();

  /**
   * Search or list assets from the external media library.
   * @param {string} query Search query, which is only given to a service that can search.
   */
  const getAssets = async (query) => {
    const isLatest = requestGuard.next();

    listedAssets = null;
    error = undefined;
    videoDownloads.clearError();
    playingId = undefined;
    playbackFailed = false;
    truncated = false;

    try {
      const listing = await fetchExternalAssetListing({
        service: { search, browse, list },
        query,
        options: listFetchOptions,
      });

      if (!isLatest()) {
        return;
      }

      listedAssets = listing.assets;
      truncated = listing.truncated;

      if (listing.folders) {
        folders = listing.folders;
      }
    } catch (ex) {
      if (!isLatest()) {
        return;
      }

      error = 'search_fetch_failed';
      // eslint-disable-next-line no-console
      console.error(ex);
    }
  };

  /**
   * Download the selected asset, if needed, and return the file and credit. If hotlinking is
   * required by the service, just return the URL instead of downloading the file. A stock asset
   * also comes with its source, which is kept in the metadata of the file.
   * @param {ExternalAsset} asset Selected asset.
   * @returns {Promise<SelectedResource | undefined>} The selected resource with the file or URL.
   */
  const getResource = async (asset) => {
    const { id, downloadURL: url, fileName, credit, pageURL, renditions } = asset;

    // Only stock videos have renditions
    if (renditions) {
      return videoDownloads.getResource(asset);
    }

    if (hotlinking) {
      return { url, credit };
    }

    const source = isStockAssets ? { service: serviceId, id, url: pageURL } : undefined;
    const license = isStockAssets ? (asset.license ?? serviceProps.license) : undefined;

    try {
      const blob = await fetchExternalAssetBlob(asset);

      return {
        url,
        credit,
        source,
        license,
        file: new File([blob], fileName, { type: blob.type }),
      };
    } catch (ex) {
      error = 'image_fetch_failed';
      // eslint-disable-next-line no-console
      console.error(ex);
    }

    return undefined;
  };

  /**
   * Play a stock video in the list, or stop it if it’s being played.
   * @param {string} id Asset ID.
   */
  const togglePlayback = (id) => {
    playingId = playingId === id ? undefined : id;
    playbackFailed = false;
  };

  /**
   * Whether a stock video is being downloaded, so the selection isn’t complete yet.
   * @returns {boolean} Result.
   */
  export const isBusy = () => videoDownloads.busy;

  /**
   * Whether files can be uploaded, which takes a service that supports it and the credentials,
   * which the user may not have provided yet.
   * @returns {boolean} Result.
   */
  export const canUpload = () => hasAuthInfo && !!upload;

  /**
   * Handle `Drop` event to upload files.
   * @param {File[]} files Dropped files.
   * @returns {Promise<boolean>} `false` if the upload failed, so the files may be uploaded again.
   * Files that can’t be uploaded, e.g. as they’re too large, are reported here instead.
   */
  export const uploadFiles = async (files) => {
    // A request without the credentials would only fail
    if (!canUpload()) {
      return false;
    }

    // The files go to the folder being browsed, or the one the search started from. The user may
    // move to another one while the files are being processed
    const targetDirPath = dirPath;
    const prepared = await prepareExternalUploads(files, allMediaLibraryOptions, { draft });

    files = prepared.validFiles;
    rejectedFilesAlert?.report(prepared);

    if (!files.length) {
      return true;
    }

    const { ok } = await runAssetCommit(
      async () => {
        const uploaded = await /** @type {NonNullable<typeof upload>} */ (upload)(files, {
          ...listFetchOptions,
          dirPath: targetDirPath,
        });

        const resources = await Promise.all(uploaded.map((asset) => getResource(asset)));

        // The user has moved to another location, which has a selection of its own
        if (destroyed) {
          return;
        }

        // The uploaded files, listed first and selected, confirm the upload
        selectedResources = resources.filter((r) => !!r).slice(0, multiple ? undefined : 1);
        listedAssets = mergeUploadedExternalAssets(uploaded, listedAssets ?? []);
      },
      { progress: 'uploading_files_progress', failure: 'uploading_files_failed' },
    );

    if (!ok) {
      // The files are uploaded one by one, so those uploaded before the failure are on the service
      // already. Reload the list to show them rather than leave them out until the next reload
      getAssets(searchQuery);
    }

    return ok;
  };

  /**
   * Whether a folder can be created in the folder being browsed, which takes a service with folder
   * support that can create one, while it’s browsed rather than searched.
   * @returns {boolean} Result.
   */
  export const canCreateFolder = () => browsing && !!createFolder;

  /**
   * Open the New Folder dialog.
   */
  export const showNewFolderDialog = () => {
    newFolderDialogOpen = true;
  };

  /**
   * Create a folder in the folder being browsed, which is then listed along with the others.
   * @param {string} name Folder name.
   */
  const createNewFolder = (name) => {
    const path = dirPath ? `${dirPath}/${name}` : name;

    runAssetCommit(
      async () => {
        await /** @type {NonNullable<typeof createFolder>} */ (createFolder)(
          path,
          listFetchOptions,
        );
        folders = [...folders, path];
      },
      { failure: 'creating_folder_failed' },
    );
  };

  /**
   * URLs of the selected resources, built once per selection change so that each listed item can
   * check its own selection without going through the whole selection.
   */
  const selectedURLs = $derived(new Set(selectedResources.map(({ url }) => url)));

  /**
   * Check if the given asset is already selected.
   * @param {ExternalAsset} asset The asset to check.
   * @returns {boolean} `true` if the asset is selected, `false` otherwise.
   */
  const isSelected = (asset) => selectedURLs.has(asset.downloadURL);

  /**
   * The latest selection state the list box reported for each asset, keyed by download URL. The
   * resource of a selected asset is only ready after an `await`, by which time the asset may have
   * been deselected: the list box reports the asset that loses a single selection after the one
   * that gets it, if it comes later in the list, and the user can move on while a file downloads.
   * @type {Map<string, boolean>}
   */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const requestedSelection = new Map();

  /**
   * Handle selection change of an asset.
   * @param {ExternalAsset} asset The asset whose selection changed.
   * @param {boolean} selected `true` if the asset is now selected, `false` otherwise.
   */
  const onSelectionChange = async (asset, selected) => {
    const { downloadURL } = asset;

    if (selected && !multiple) {
      // A new single selection replaces the earlier one, including a pick hidden by a search or
      // left in another folder, which the list box doesn’t deselect, and a pick still downloading
      [...requestedSelection.keys()].forEach((url) => {
        requestedSelection.set(url, false);
        videoDownloads.abort(url);
      });
      // Drop the earlier pick right away, so it can’t be inserted while the new one is downloading
      selectedResources = [];
    }

    requestedSelection.set(downloadURL, selected);

    if (selected) {
      const resource = await getResource(asset);

      // Read the selection again, as it may have changed during the `await`. The user may also
      // have moved to another location, which has a selection of its own
      if (resource && !destroyed && requestedSelection.get(downloadURL)) {
        selectedResources = getSelectionWithResource({
          resources: selectedResources,
          resource,
          /**
           * Check if a selected resource comes from the same asset.
           * @param {SelectedResource} r Selected resource.
           * @returns {boolean} Result.
           */
          isSame: (r) => r.url === downloadURL,
          multiple,
        });
      }
    } else {
      videoDownloads.abort(downloadURL);
      selectedResources = selectedResources.filter((r) => r.url !== downloadURL);
    }
  };

  /**
   * Load the stored credentials. Fetching the assets is left to the effect below, which reacts to
   * `hasAuthInfo` being set.
   */
  const loadAuthInfo = () => {
    const options = getFetchOptions(serviceProps);

    apiKey = options.apiKey;
    userName = options.userName;
    password = options.password;
    hasAuthInfo = authType === 'none' || !!apiKey || !!password;
  };

  onDestroy(() => {
    destroyed = true;
    videoDownloads.abortAll();
  });

  onMount(() => {
    (async () => {
      if (typeof init === 'function') {
        hasConfig = false;
        hasConfig = await init();
      }

      if (!hasConfig) {
        return;
      }

      loadAuthInfo();
      listedAssets = null;
    })();
  });

  watch(
    () => [searchQuery, hasAuthInfo],
    () => {
      if (hasAuthInfo) {
        getAssets(searchQuery);
      }
    },
  );
</script>

{#snippet breadcrumb()}
  {#if browsing}
    <PickerBreadcrumb
      rootLabel={serviceLabel}
      path={dirPath}
      onNavigate={(path) => {
        dirPath = path;
      }}
    />
  {/if}
{/snippet}

{#snippet content()}
  {#if !listedAssets}
    <EmptyState>
      <span role="alert">{_(searchQuery ? 'searching' : 'loading')}</span>
    </EmptyState>
  {:else if !panelAssets.length && !subfolders.length}
    {@render breadcrumb()}
    <EmptyState>
      <span role="alert">{_('no_files_found')}</span>
    </EmptyState>
  {:else}
    {@render breadcrumb()}
    {#if videoDownloads.error}
      <Alert status="error">
        {_(`assets_dialog.error.${videoDownloads.error}`, {
          values: { size: formatSize(videoDownloads.maxSize) },
        })}
      </Alert>
    {/if}
    {#if playbackFailed}
      <Alert status="error">{_('assets_dialog.error.video_play_failed')}</Alert>
    {/if}
    {#if videoDownloads.busy}
      <div role="status" class="download-status">
        {_('assets_dialog.downloading_video')}
        {#if videoDownloads.ratio !== undefined}
          <Progressbar
            now={Math.round(videoDownloads.ratio * 100)}
            ariaLabel={_('assets_dialog.downloading_video')}
          />
        {/if}
      </div>
    {/if}
    {#if truncated}
      <PaneInfobar status="warning">
        {_('external_assets_truncated')}
      </PaneInfobar>
    {/if}
    <div role="none" class="grid-wrapper">
      <SimpleImageGrid
        {viewType}
        {gridId}
        {multiple}
        {kind}
        {subfolders}
        onOpenSubfolder={({ path }) => {
          dirPath = path;
        }}
        items={panelAssets}
        itemKey="id"
      >
        {#snippet renderItem(/** @type {ExternalAsset} */ asset)}
          {const {
            id,
            previewURL,
            description,
            kind: _kind,
            renditions,
            duration,
          } = $derived(asset)}
          {const durationLabel = $derived(duration ? formatShortDuration(duration) : '')}
          {const playing = $derived(playingId === id)}
          {#snippet playButton()}
            <PlayVideoButton
              name={description}
              {durationLabel}
              {playing}
              onToggle={() => {
                togglePlayback(id);
              }}
            />
          {/snippet}
          <!-- The list box keeps a clicked option selected, so it’s made again once the download
            fails, to be picked again -->
          {#key videoDownloads.getFailureCount(asset.downloadURL)}
            <SimpleImageGridItem
              value={id}
              ariaLabel={description}
              description={renditions
                ? durationLabel
                  ? _('assets_dialog.video_duration', { values: { duration: durationLabel } })
                  : _('assets_dialog.video')
                : undefined}
              {viewType}
              {multiple}
              selected={isSelected(asset)}
              overlay={renditions ? playButton : undefined}
              onChange={({ detail: { selected } }) => {
                onSelectionChange(asset, selected);
              }}
            >
              {#if renditions && playing}
                <AssetPreview
                  kind="video"
                  src={getVideoPreviewURL(renditions)}
                  variant="tile"
                  dissolve={false}
                  poster={previewURL}
                  autoplay
                  onended={() => {
                    playingId = undefined;
                  }}
                  onError={() => {
                    playingId = undefined;
                    playbackFailed = true;
                  }}
                />
              {:else}
                <!-- A stock video is shown by its poster image until it’s played -->
                <AssetPreview
                  kind={renditions ? 'image' : _kind}
                  src={previewURL}
                  alt={description}
                  variant="tile"
                  crossorigin="anonymous"
                />
              {/if}
              {#if viewType === 'list' || (!env.isSmallScreen && !isStockAssets)}
                <!-- The path is relative to the folder being browsed -->
                <AssetPath
                  {...isStockAssets
                    ? { caption: description }
                    : { path: browsing ? getRelativePath(description, dirPath) : description }}
                />
              {/if}
            </SimpleImageGridItem>
          {/key}
        {/snippet}
      </SimpleImageGrid>
    </div>
  {/if}
{/snippet}

{#if hasAuthInfo}
  {#if error}
    <EmptyState>
      <span role="alert">{_(`assets_dialog.error.${error}`)}</span>
    </EmptyState>
  {:else if upload}
    <DropZone accept={fieldConfig?.accept} multiple onDrop={({ files }) => uploadFiles(files)}>
      {@render content()}
    </DropZone>
  {:else}
    {@render content()}
  {/if}
{:else if hasConfig}
  <CloudServiceAuth {serviceProps} onAuth={loadAuthInfo} />
{:else}
  <EmptyState>
    <span role="alert">{_('cloud_storage.invalid')}</span>
  </EmptyState>
{/if}

<RejectedFilesAlertDialog bind:this={rejectedFilesAlert} {maxSize} />

{#if createFolder}
  <SubfolderNameDialog
    bind:open={newFolderDialogOpen}
    title={_('new_folder')}
    okLabel={_('new_folder_create')}
    description={_('new_folder_description', { values: { folder: folderLabel } })}
    {takenNames}
    onSubmit={(name) => {
      createNewFolder(name);
    }}
  />
{/if}

<style>
  .grid-wrapper {
    overflow-y: auto;
    height: 100%;
  }

  .download-status {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    font-size: var(--sui-font-size-sm);
  }
</style>
