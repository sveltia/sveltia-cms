<!--
  @component
  The Select Assets dialog, which is kept in the `assets` chunk. The chunk is fetched in the
  background as soon as this is mounted, so a click that opens the dialog doesn’t wait for it. The
  props not listed below are given to the dialog.
-->
<script>
  import { onMount } from 'svelte';

  import ChunkDialog from '$lib/components/common/chunk-dialog.svelte';
  import { assetsChunk } from '$lib/services/assets/assets-loader';
  import { showContentOverlay } from '$lib/services/contents/editor';

  /**
   * @import { ComponentProps } from 'svelte';
   * @import SelectAssetsDialog from './select-assets-dialog.svelte';
   */

  /** @type {ComponentProps<typeof SelectAssetsDialog>} */
  let {
    open = $bindable(false),
    pendingFiles = $bindable([]),
    onClose = undefined,
    ...props
  } = $props();

  onMount(() => {
    assetsChunk.preload();
  });

  // Close along with the content overlay. The dialog does so itself once it’s loaded, but it would
  // otherwise still open if the user leaves the editor while the chunk is on the way
  $effect(() => {
    if (!showContentOverlay.current) {
      open = false;
    }
  });
</script>

<ChunkDialog
  chunk={assetsChunk}
  exportName="SelectAssetsDialog"
  failureKey="asset_tools_load_failed"
  bind:open
  onClose={() => {
    // Files that couldn’t be uploaded mustn’t go up the next time the dialog is opened
    pendingFiles = [];
    onClose?.();
  }}
>
  {#snippet dialog(/** @type {typeof SelectAssetsDialog} */ Dialog, onDialogClose)}
    <Dialog {...props} bind:open bind:pendingFiles onClose={onDialogClose} />
  {/snippet}
</ChunkDialog>
