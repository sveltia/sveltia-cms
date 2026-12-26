<!--
  @component
  The panel to create an image, which is kept in the `image-tools` chunk and rendered once the chunk
  is loaded. If the chunk can’t be loaded, e.g. when the user is offline, a button to try again is
  shown in its place.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, EmptyState } from '@sveltia/ui';

  import { getConnectionErrorKey, getFailureMessage } from '$lib/services/app/connectivity';
  import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';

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

  /** @type {Error | undefined} */
  let loadError = $state.raw();

  const ImageCreationPanel = $derived(
    imageToolsChunk.loaded.current ? imageToolsChunk.get().ImageCreationPanel : undefined,
  );

  /**
   * Load the chunk.
   */
  const load = () => {
    loadError = undefined;
    imageToolsChunk.load().catch((error) => {
      // eslint-disable-next-line no-console
      console.error(error);
      loadError = error;
    });
  };

  load();
</script>

{#if ImageCreationPanel}
  <ImageCreationPanel {method} {hidden} {accept} {options} {onCreate} />
{:else}
  <div role="none" {hidden}>
    <EmptyState>
      {#if loadError}
        <Alert status="error">
          {getFailureMessage('image_tools_load_failed', getConnectionErrorKey(loadError))}
        </Alert>
        <Button variant="secondary" label={_('try_again')} onclick={load} />
      {:else}
        <span role="status">{_('loading')}</span>
      {/if}
    </EmptyState>
  </div>
{/if}

<style>
  div:not([hidden]) {
    display: contents;
  }
</style>
