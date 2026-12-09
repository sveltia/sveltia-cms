<!--
  @component
  Main area of the Asset Library for a cloud storage service selected under External Locations. It
  mirrors the layout used for repository folders — toolbars, list and Info pane — but works on the
  assets fetched from the service’s API rather than the ones in the repository.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Toast } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import AssetList from '$lib/components/assets/list/external/asset-list.svelte';
  import DeleteFolderDialog from '$lib/components/assets/list/external/delete-folder-dialog.svelte';
  import FolderInfoPanel from '$lib/components/assets/list/external/folder-info-panel.svelte';
  import InfoPanel from '$lib/components/assets/list/external/info-panel.svelte';
  import NewFolderDialog from '$lib/components/assets/list/external/new-folder-dialog.svelte';
  import PrimaryToolbar from '$lib/components/assets/list/external/primary-toolbar.svelte';
  import RenameDialog from '$lib/components/assets/list/external/rename-dialog.svelte';
  import RenameFolderDialog from '$lib/components/assets/list/external/rename-folder-dialog.svelte';
  import SecondarySidebar from '$lib/components/assets/list/secondary-sidebar.svelte';
  import SecondaryToolbar from '$lib/components/assets/list/secondary-toolbar.svelte';
  import RejectedFilesAlertDialog from '$lib/components/assets/shared/rejected-files-alert-dialog.svelte';
  import PageContainerMainArea from '$lib/components/common/page-container-main-area.svelte';
  import PaneInfobar from '$lib/components/common/pane-infobar.svelte';
  import {
    externalAssets,
    externalAssetSearchTerms,
    externalAssetsTruncated,
    focusedExternalAsset,
    hasFolderSupport,
    selectedCloudService,
    selectedExternalAssets,
  } from '$lib/services/assets/external';
  import {
    externalAssetsToast,
    getSharedMediaLibraryOptions,
    uploadExternalAssets,
    uploadingExternalAssets,
  } from '$lib/services/assets/external/data';
  import {
    externalAssetGroups,
    externalAssetSortKeys,
    externalAssetViewGroups,
    listedExternalAssets,
  } from '$lib/services/assets/external/view';

  /**
   * @import { ExternalAsset, MediaLibraryService } from '$lib/types/private';
   */

  /** The component is only rendered while a service is selected. */
  const service = $derived(/** @type {MediaLibraryService} */ (selectedCloudService.current));
  /* v8 ignore start -- only read to report a file exceeding the configured size */
  const maxSize = $derived(getSharedMediaLibraryOptions().max_file_size ?? Infinity);
  /* v8 ignore stop */

  /** @type {RejectedFilesAlertDialog | undefined} */
  let rejectedFilesAlert = $state();

  // Upload the files dropped on the list, picked with the Upload button or chosen to replace an
  // existing asset
  $effect(() => {
    const { files, originalAsset } = uploadingExternalAssets.current;

    if (!files.length) {
      return;
    }

    untrack(async () => {
      uploadingExternalAssets.current = { files: [] };

      rejectedFilesAlert?.report(await uploadExternalAssets(files, { originalAsset }));
    });
  });
</script>

{#snippet folderInfo()}
  <FolderInfoPanel />
{/snippet}

<PageContainerMainArea
  id="assets-container"
  aria-label={_('x_asset_folder', { values: { folder: service.serviceLabel } })}
>
  {#snippet primaryToolbar()}
    <PrimaryToolbar />
  {/snippet}
  {#snippet secondaryToolbar()}
    {#if externalAssets.current?.length}
      <!-- The menus stay enabled while a filter or search narrows the list, so it can be reset -->
      <SecondaryToolbar
        allItems={listedExternalAssets.current}
        selectedItems={selectedExternalAssets}
        totalCount={externalAssets.current.length}
        sortKeys={externalAssetSortKeys.current}
        groups={externalAssetViewGroups.current}
        groupNames={Object.keys(externalAssetGroups.current)}
        searchTerms={externalAssetSearchTerms}
      />
    {/if}
  {/snippet}
  {#snippet mainContent()}
    {#if externalAssetsTruncated.current}
      <!-- The service holds more files than are listed at once, so some of them are left out -->
      <PaneInfobar status="warning">
        {_('external_assets_truncated')}
      </PaneInfobar>
    {/if}
    <AssetList />
  {/snippet}
  {#snippet secondarySidebar()}
    <!-- A service with its own widget lists no assets here, so there is nothing to describe -->
    {#if service.authType !== 'widget'}
      <!-- A service without folders has nothing to describe in place of an asset -->
      <SecondarySidebar
        asset={focusedExternalAsset.current}
        fallback={hasFolderSupport(service) && externalAssets.current ? folderInfo : undefined}
      >
        {#snippet children(/** @type {ExternalAsset} */ asset)}
          <InfoPanel {asset} />
        {/snippet}
      </SecondarySidebar>
    {/if}
  {/snippet}
</PageContainerMainArea>

<RenameDialog />
{#if hasFolderSupport(service)}
  <NewFolderDialog />
  <RenameFolderDialog />
  <DeleteFolderDialog />
{/if}

<Toast bind:show={externalAssetsToast.current.show}>
  <Alert status={externalAssetsToast.current.status}>
    {_(externalAssetsToast.current.message)}
  </Alert>
</Toast>

<RejectedFilesAlertDialog bind:this={rejectedFilesAlert} {maxSize} />
