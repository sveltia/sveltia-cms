<!--
  @component
  The Edit Image dialog, which is kept in the `image-tools` chunk.
-->
<script>
  import ChunkDialog from '$lib/components/common/chunk-dialog.svelte';
  import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';

  /**
   * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to open the dialog.
   * @property {Blob | undefined} blob Image file.
   * @property {string} name File name.
   * @property {(file: File, edit: ImageEdit) => void} onSave Called with the edited image and
   * what has been done to it when the dialog is closed with the Save button.
   * @property {() => void} [onClose] Called whenever the dialog is closed, after `onSave`,
   * including when it’s closed before it could be shown.
   */

  /** @type {Props} */
  let { open = $bindable(false), blob, name, onSave, onClose = undefined } = $props();
</script>

<ChunkDialog
  chunk={imageToolsChunk}
  exportName="EditImageDialog"
  failureKey="image_tools_load_failed"
  bind:open
  {blob}
  {name}
  {onSave}
  {onClose}
/>
