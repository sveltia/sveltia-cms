<script>
  import { _ } from '@sveltia/i18n';

  import CreateImageButton from '$lib/components/assets/list/create-image-button.svelte';
  import DeleteAssetsButton from '$lib/components/assets/list/delete-assets-button.svelte';
  import DownloadAssetsButton from '$lib/components/assets/list/download-assets-button.svelte';
  import CopyAssetsButton from '$lib/components/assets/list/external/copy-assets-button.svelte';
  import EditOptionsButton from '$lib/components/assets/list/external/edit-options-button.svelte';
  import NewFolderButton from '$lib/components/assets/list/external/new-folder-button.svelte';
  import UploadAssetsButton from '$lib/components/assets/list/external/upload-assets-button.svelte';
  import PreviewAssetButton from '$lib/components/assets/list/preview-asset-button.svelte';
  import PrimaryToolbar from '$lib/components/assets/list/primary-toolbar.svelte';
  import PaneInfobar from '$lib/components/common/pane-infobar.svelte';
  import {
    browseExternalFolder,
    canPreviewExternalAsset,
    externalAssets,
    getExternalAssetPath,
    hasAuthInfo,
    selectedCloudService,
    selectedExternalDirPath,
    selectedOrFocusedExternalAssets,
  } from '$lib/services/assets/external';
  import { deleteExternalAssets, fetchExternalAssetBlob } from '$lib/services/assets/external/data';
  import {
    browsingExternalFolders,
    listedExternalAssets,
  } from '$lib/services/assets/external/view';
  import { externalAssetsLocked } from '$lib/services/assets/folders';
  import {
    canMoveInLibrary,
    canRenameInLibrary,
    getExternalAssetsReadonlyMessage,
  } from '$lib/services/config/readonly';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @import { MediaLibraryService } from '$lib/types/private';
   */

  /** The component is only rendered while a service is selected. */
  const service = $derived(/** @type {MediaLibraryService} */ (selectedCloudService.current));
  /**
   * Names of the folders leading to the one being browsed, from the service root down. A search
   * looks through the whole service, so the trail is left out while one is under way.
   */
  const subfolderNames = $derived(
    browsingExternalFolders.current && selectedExternalDirPath.current
      ? selectedExternalDirPath.current.split('/')
      : [],
  );
  /** The files the toolbar acts on: the ticked ones, or else the focused one. */
  const assets = $derived(selectedOrFocusedExternalAssets.current);
  /** The only file the toolbar acts on, which the actions on a single file apply to. */
  const asset = $derived(assets.length === 1 ? assets[0] : undefined);
  const readonlyMessage = $derived(getExternalAssetsReadonlyMessage());
  // The menu would be empty if the `asset_library` options turned off all the service supports
  const editOptionsShown = $derived(
    (!!service.rename && canRenameInLibrary()) ||
      !!service.replace ||
      (!!service.delete && canMoveInLibrary()),
  );
  // The floating buttons on a small screen are left out when they can’t be used
  const createShown = $derived(
    !!service.upload &&
      (!env.isSmallScreen || (!!externalAssets.current && !externalAssetsLocked.current)),
  );
  // The same goes for the Upload button when the empty list has one of its own
  const uploadShown = $derived(
    createShown && (!env.isSmallScreen || !!externalAssets.current?.length),
  );
</script>

<!-- A service with its own widget is managed there, which can’t be prevented here -->
{#if service.authType !== 'widget' && readonlyMessage}
  <PaneInfobar>
    {readonlyMessage}
  </PaneInfobar>
{/if}
<PrimaryToolbar
  rootLabel={service.serviceLabel}
  {subfolderNames}
  onBrowse={(depth) => {
    browseExternalFolder(subfolderNames.slice(0, depth).join('/'));
  }}
>
  {#snippet actions()}
    <!-- A service with its own widget lists no assets here, so the controls would never work -->
    {#if service.authType !== 'widget'}
      <PreviewAssetButton
        path={asset ? getExternalAssetPath(service, asset) : undefined}
        disabled={!asset || !canPreviewExternalAsset(asset)}
      />
      <CopyAssetsButton {assets} />
      <DownloadAssetsButton {assets} getName={(a) => a.fileName} getBlob={fetchExternalAssetBlob} />
      <!-- The controls for operations the service doesn’t support are hidden, not disabled -->
      {#if service.delete}
        <DeleteAssetsButton
          {assets}
          disabled={externalAssetsLocked.current}
          deleteAssets={deleteExternalAssets}
          listedCount={listedExternalAssets.current.length}
        />
      {/if}
      {#if editOptionsShown}
        <EditOptionsButton {asset} {assets} />
      {/if}
    {/if}
  {/snippet}
  {#snippet fab()}
    <NewFolderButton />
    {#if createShown}
      <CreateImageButton disabled={!hasAuthInfo(service) || externalAssetsLocked.current} />
    {/if}
    {#if uploadShown}
      <UploadAssetsButton label={env.isSmallScreen ? undefined : _('upload')} />
    {/if}
  {/snippet}
</PrimaryToolbar>
