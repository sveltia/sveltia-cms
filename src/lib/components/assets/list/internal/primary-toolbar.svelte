<script>
  import { _, locale as appLocale } from '@sveltia/i18n';

  import CreateImageButton from '$lib/components/assets/list/create-image-button.svelte';
  import DownloadAssetsButton from '$lib/components/assets/list/download-assets-button.svelte';
  import CopyAssetsButton from '$lib/components/assets/list/internal/copy-assets-button.svelte';
  import DeleteAssetsButton from '$lib/components/assets/list/internal/delete-assets-button.svelte';
  import EditOptionsButton from '$lib/components/assets/list/internal/edit-options-button.svelte';
  import NewFolderButton from '$lib/components/assets/list/internal/new-folder-button.svelte';
  import UploadAssetsButton from '$lib/components/assets/list/internal/upload-assets-button.svelte';
  import PreviewAssetButton from '$lib/components/assets/list/preview-asset-button.svelte';
  import PrimaryToolbar from '$lib/components/assets/list/primary-toolbar.svelte';
  import PaneInfobar from '$lib/components/common/pane-infobar.svelte';
  import { goBack, goto } from '$lib/services/app/navigation';
  import { selectedAssetFolder } from '$lib/services/assets/folders';
  import { getAssetBlob } from '$lib/services/assets/info';
  import { canPreviewAsset } from '$lib/services/assets/kinds';
  import { getAssetFolderHistoryState } from '$lib/services/assets/navigation';
  import { getAssetLibraryPath } from '$lib/services/assets/route';
  import { selectedOrFocusedAssets } from '$lib/services/assets/state';
  import { canAddAssets, selectedSubfolderPath } from '$lib/services/assets/subfolders';
  import { getFolderLabelByCollection, listedAssets } from '$lib/services/assets/view';
  import { getAssetFolderReadonlyMessage } from '$lib/services/config/readonly';
  import { env } from '$lib/services/user/env.svelte';
  import { createPath } from '$lib/services/utils/file';

  const folder = $derived(selectedAssetFolder.current);
  // `appLocale.current` is a key, because `getFolderLabelByCollection` can return a localized label
  const folderLabel = $derived(
    appLocale.current && folder ? getFolderLabelByCollection(folder) : '',
  );
  /** Names of the subfolders leading to the one being browsed, from the folder root down. */
  const subfolderNames = $derived(
    selectedSubfolderPath.current ? selectedSubfolderPath.current.split('/') : [],
  );
  /** The files the toolbar acts on: the ticked ones, or else the focused one. */
  const assets = $derived(selectedOrFocusedAssets.current);
  /** The only file the toolbar acts on, which the actions on a single file apply to. */
  const asset = $derived(assets.length === 1 ? assets[0] : undefined);
  const readonlyMessage = $derived(getAssetFolderReadonlyMessage(folder));

  /**
   * Browse an ancestor of the subfolder being browsed. The selected asset folder travels as history
   * state, the same way it does from the sidebar, so the page can tell it from another folder
   * sharing its path.
   * @param {number} depth How many subfolder names to keep, `0` being the folder root.
   * @param {boolean} back Whether to go back in the history if the ancestor is the previous page,
   * as the back button on small screens does.
   */
  const browseAncestor = (depth, back) => {
    const path = getAssetLibraryPath(
      createPath([folder?.internalPath, ...subfolderNames.slice(0, depth)]),
    );

    const options = { transitionType: /** @type {const} */ ('backwards'), state: { folder } };

    if (back) {
      goBack(path, options);
    } else {
      goto(path, options);
    }
  };
</script>

{#if readonlyMessage}
  <PaneInfobar>
    {readonlyMessage}
  </PaneInfobar>
{/if}
<PrimaryToolbar rootLabel={folderLabel} {subfolderNames} onBrowse={browseAncestor}>
  {#snippet actions()}
    <PreviewAssetButton
      path={asset ? getAssetLibraryPath(asset.path) : undefined}
      disabled={!asset || !canPreviewAsset(asset)}
      state={getAssetFolderHistoryState()}
    />
    <CopyAssetsButton {assets} />
    <DownloadAssetsButton {assets} getName={(a) => a.name} getBlob={getAssetBlob} />
    <DeleteAssetsButton {assets} listedCount={listedAssets.current.length} />
    <EditOptionsButton {asset} {assets} />
  {/snippet}
  {#snippet fab()}
    <!-- A folder-level action like Upload, so it sits with the Upload button on every screen size
    rather than with the asset actions, which are hidden on medium screens -->
    <NewFolderButton />
    <!-- The empty list has an Upload button of its own, but no New button -->
    {#if !env.isSmallScreen || canAddAssets.current}
      <CreateImageButton disabled={!canAddAssets.current} />
    {/if}
    {#if !env.isSmallScreen || (listedAssets.current.length && canAddAssets.current)}
      <UploadAssetsButton label={env.isSmallScreen ? undefined : _('upload')} />
    {/if}
  {/snippet}
</PrimaryToolbar>
