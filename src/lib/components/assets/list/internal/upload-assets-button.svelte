<!--
  @component Upload button for a repository folder, which opens the Upload Assets dialog.
-->
<script>
  import UploadButton from '$lib/components/assets/list/upload-button.svelte';
  import { canAddAssets } from '$lib/services/assets/subfolders';
  import { showUploadAssetsDialog } from '$lib/services/assets/view';

  /**
   * @typedef {object} Props
   * @property {string} [label] Button label. If `undefined`, the button will be iconic.
   */

  /** @type {Props} */
  let { label = undefined } = $props();
</script>

<UploadButton
  {label}
  disabled={!canAddAssets.current}
  onclick={() => {
    showUploadAssetsDialog.current = true;
  }}
/>
