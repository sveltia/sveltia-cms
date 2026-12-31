<!--
  @component
  Edit options menu for an asset on a cloud storage service: Rename, Move and Replace. The
  file is overwritten on the service right away, which can’t be undone, so replacing it has to be
  confirmed first.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { ConfirmationDialog, FilePicker } from '@sveltia/ui';

  import EditOptionsMenu from '$lib/components/assets/list/edit-options-menu.svelte';
  import UploadAssetsPreview from '$lib/components/assets/shared/upload-assets-preview.svelte';
  import { renamingExternalAsset, selectedCloudService } from '$lib/services/assets/external';
  import { uploadingExternalAssets } from '$lib/services/assets/external/data';
  import { externalAssetsLocked } from '$lib/services/assets/folders';
  import { canMoveExternalAssets } from '$lib/services/assets/movable';
  import { assetMoveRequest } from '$lib/services/assets/state';
  import { canMoveInLibrary, canRenameInLibrary } from '$lib/services/config/readonly';

  /**
   * @import { Snippet } from 'svelte';
   * @import { ExternalAsset } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {ExternalAsset} [asset] Selected asset.
   * @property {ExternalAsset[]} [assets] Assets the Move item applies to, as several can be
   * selected in the list. Default: the selected asset.
   * @property {Snippet} [extraItems] Slot content.
   */

  /** @type {Props} */
  let { asset, assets = asset ? [asset] : [], extraItems = undefined } = $props();

  /** @type {FilePicker | undefined} */
  let replaceFilePicker = $state();
  let showReplaceDialog = $state(false);

  const service = $derived(selectedCloudService.current);
  /**
   * Replacement to be confirmed: the file picked and the asset it was picked for. It’s dropped,
   * along with the dialog, once another service is selected, e.g. with the browser’s back button,
   * as the file would otherwise be written to that service.
   * @type {{ file: File, originalAsset: ExternalAsset } | undefined}
   */
  let replacement = $derived.by(() => {
    void service;

    return undefined;
  });

  /**
   * Ask to confirm replacing the asset with the given file.
   * @param {File} file File.
   */
  const confirmReplacing = (file) => {
    /* v8 ignore next 3 -- the picker is only opened for an asset */
    if (asset) {
      replacement = { file, originalAsset: asset };
      showReplaceDialog = true;
    }
  };
</script>

<!--
  The items for operations the service doesn’t support, or turned off with the `asset_library`
  options, are omitted rather than disabled
-->
<EditOptionsMenu
  readOnly={externalAssetsLocked.current}
  canRename={!!asset}
  canReplace={!!asset}
  canMove={!!service && canMoveExternalAssets(service, assets)}
  onRename={service?.rename && canRenameInLibrary()
    ? () => {
        renamingExternalAsset.current = asset;
      }
    : undefined}
  onMove={service?.delete && canMoveInLibrary()
    ? () => {
        assetMoveRequest.current = { externalAssets: [...assets], service };
      }
    : undefined}
  onReplace={service?.replace
    ? () => {
        replaceFilePicker?.open();
      }
    : undefined}
  {extraItems}
/>

<FilePicker
  bind:this={replaceFilePicker}
  onSelect={({ file }) => {
    confirmReplacing(file);
  }}
/>

{#if replacement}
  {const { file, originalAsset } = $derived(replacement)}
  <ConfirmationDialog
    bind:open={showReplaceDialog}
    title={_('replace_asset')}
    okLabel={_('replace')}
    onOk={() => {
      uploadingExternalAssets.current = { files: [file], originalAsset };
    }}
  >
    <div role="none" class="replacing">
      <div role="none">
        <!-- The path tells it from a file of the same name in another folder -->
        {_('confirm_replacing_file', { values: { name: originalAsset.description } })}
      </div>
      <UploadAssetsPreview files={[file]} removable={false} />
    </div>
  </ConfirmationDialog>
{/if}

<style>
  .replacing {
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow-wrap: anywhere;
  }
</style>
