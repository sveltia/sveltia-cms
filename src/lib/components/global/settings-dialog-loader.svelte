<!--
  @component
  The Settings dialog, which is kept in the `settings` chunk.
-->
<script>
  import ChunkDialog from '$lib/components/common/chunk-dialog.svelte';
  import { settingsChunk } from '$lib/services/app/settings-loader';

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to open the dialog. Reset if the dialog can’t be loaded.
   * @property {() => void} [onClose] Function called once the dialog is closed, or if it can’t be
   * loaded.
   */

  /** @type {Props} */
  let { open = $bindable(false), onClose = undefined } = $props();
</script>

<ChunkDialog
  chunk={settingsChunk}
  exportName="SettingsDialog"
  failureKey="settings_load_failed"
  bind:open
  {onClose}
/>
