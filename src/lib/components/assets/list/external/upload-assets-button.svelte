<!--
  @component Upload button for a cloud storage service, which opens the file picker.
-->
<script>
  import { FilePicker } from '@sveltia/ui';

  import UploadButton from '$lib/components/assets/list/upload-button.svelte';
  import { hasAuthInfo, selectedCloudService } from '$lib/services/assets/external';
  import { uploadingExternalAssets } from '$lib/services/assets/external/data';
  import { externalAssetsLocked } from '$lib/services/assets/folders';

  /**
   * @typedef {object} Props
   * @property {string} [label] Button label. If `undefined`, the button will be iconic.
   */

  /** @type {Props} */
  let { label = undefined } = $props();

  /** @type {FilePicker | undefined} */
  let filePicker = $state();

  const service = $derived(selectedCloudService.current);
  const disabled = $derived(
    !service?.upload || !hasAuthInfo(service) || externalAssetsLocked.current,
  );
</script>

<UploadButton
  {label}
  {disabled}
  onclick={() => {
    filePicker?.open();
  }}
/>

<FilePicker
  multiple
  bind:this={filePicker}
  onSelect={({ files }) => {
    uploadingExternalAssets.current = { files };
  }}
/>
