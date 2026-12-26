<!--
  @component
  The Edit Metadata dialog, which is kept in the `assets` chunk.
-->
<script>
  import ChunkDialog from '$lib/components/common/chunk-dialog.svelte';
  import { assetsChunk } from '$lib/services/assets/assets-loader';

  /**
   * @import { ComponentProps } from 'svelte';
   * @import EditMetadataDialog from './edit-metadata-dialog.svelte';
   */

  /** @type {ComponentProps<typeof EditMetadataDialog>} */
  let { open = $bindable(false), form, okLabel = undefined, onSave } = $props();
</script>

<ChunkDialog
  chunk={assetsChunk}
  exportName="EditMetadataDialog"
  failureKey="asset_tools_load_failed"
  bind:open
  {form}
  {okLabel}
  {onSave}
/>
