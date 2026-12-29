<!--
  @component
  The Upload Assets confirmation dialog, which is kept in the `assets` chunk and loaded once there
  are files to upload. If it can’t be loaded, the files are dropped, and the user is told.
-->
<script>
  import ChunkDialog from '$lib/components/common/chunk-dialog.svelte';
  import { assetsChunk } from '$lib/services/assets/assets-loader';
  import { uploadingAssets } from '$lib/services/assets/state';
  import { showAssetOverlay, showUploadAssetsConfirmDialog } from '$lib/services/assets/view';

  /**
   * Forget the files to be uploaded.
   */
  const clearFiles = () => {
    uploadingAssets.current = { folder: undefined, files: [] };
  };

  // Close the dialog along with the asset details overlay. This is here rather than in the dialog,
  // which is only mounted once it has files, and would forget them right away
  $effect(() => {
    if (!showAssetOverlay.current) {
      clearFiles();
    }
  });
</script>

<ChunkDialog
  chunk={assetsChunk}
  exportName="UploadAssetsConfirmDialog"
  failureKey="asset_tools_load_failed"
  bind:open={
    () => showUploadAssetsConfirmDialog.current,
    (open) => {
      if (!open) {
        clearFiles();
      }
    }
  }
/>
