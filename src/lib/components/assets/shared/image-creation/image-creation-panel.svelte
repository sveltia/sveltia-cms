<!--
  @component
  Panel to create an image with the given method, shared by the Select Image dialog and the Create
  Image dialog of the Asset Library. An image too large to be uploaded isn’t handed over, so it can
  be cropped or resized first.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Toast } from '@sveltia/ui';

  import AiPanel from '$lib/components/assets/shared/image-creation/ai-panel.svelte';
  import CapturePanel from '$lib/components/assets/shared/image-creation/capture-panel.svelte';
  import QrCodePanel from '$lib/components/assets/shared/image-creation/qr-code-panel.svelte';
  import { formatSize } from '$lib/services/assets/file-size';
  import { isImageTooLarge } from '$lib/services/assets/image-creation/size';

  /**
   * @import { ImageCreationMethodName, SharedMediaLibraryOptions } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {ImageCreationMethodName} method Creation method.
   * @property {boolean} [hidden] Whether to hide the panel while keeping its state.
   * @property {string} [accept] File types accepted by the field, if any.
   * @property {SharedMediaLibraryOptions} [options] Options of the media library the image goes to.
   * @property {(file: File) => void} onCreate Called with the image once the user is done.
   */

  /** @type {Props} */
  let { method, hidden = false, accept, options = {}, onCreate } = $props();

  let showSizeError = $state(false);

  /**
   * Hand over the image unless it’s too large.
   * @param {File} file Image.
   */
  const submit = (file) => {
    if (isImageTooLarge(file, options)) {
      showSizeError = true;
    } else {
      onCreate(file);
    }
  };
</script>

<div role="none" {hidden}>
  {#if method === 'qr_code'}
    <QrCodePanel onCreate={submit} />
  {:else if method === 'camera'}
    <CapturePanel source="camera" onCreate={submit} />
  {:else if method === 'screenshot'}
    <CapturePanel source="screen" onCreate={submit} />
  {:else if method === 'ai'}
    <AiPanel {accept} onCreate={submit} />
  {/if}
</div>

<Toast bind:show={showSizeError}>
  <Alert status="error">
    {_('warning_oversized_files', {
      values: { count: 1, size: formatSize(/** @type {number} */ (options.max_file_size)) },
    })}
  </Alert>
</Toast>

<style>
  div:not([hidden]) {
    display: contents;
  }
</style>
