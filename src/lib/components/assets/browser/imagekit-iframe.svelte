<!--
  @component ImageKit Media Library widget, embedded in an iframe shown in a modal dialog. This is a
  minimal implementation of the official widget script, which only sets up the iframe and talks to
  it with `postMessage`, so we don’t need to load the third-party script. The iframe is created the
  first time the widget is opened, and kept while the dialog is closed, so the user stays signed in
  and the library doesn’t have to load again, unless the settings change.
  @see https://github.com/imagekit-developer/embeddable-media-library
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Modal } from '@sveltia/ui';

  import {
    closeWidget,
    getSelectedResources,
    parseMessage,
    sendSettings,
    widgetFrame,
    widgetRequest,
  } from '$lib/services/integrations/media-libraries/cloud/imagekit';

  /** @type {HTMLIFrameElement | undefined} */
  let iframe = $state();

  const request = $derived(widgetRequest.current);
  const frame = $derived(widgetFrame.current);

  /**
   * Close the widget when the modal is dismissed.
   * @param {boolean} open Whether the modal is open.
   */
  const setOpen = (open) => {
    /* v8 ignore next -- the modal only ever closes itself; it’s opened by `openWidget()` */
    if (!open) {
      closeWidget();
    }
  };

  /**
   * Handle a message from the widget.
   * @param {MessageEvent} event The message event.
   */
  const onMessage = (event) => {
    const data = parseMessage(event, iframe?.contentWindow);

    if (!data) {
      return;
    }

    if (data.eventType === 'INSERT') {
      const resources = getSelectedResources(data.data);

      // Files without a usable URL can’t be inserted, so the widget stays open to pick others
      if (!resources.length) {
        return;
      }

      request?.onSelect(resources);
      closeWidget();
    }

    if (data.eventType === 'CLOSE_MEDIA_LIBRARY_WIDGET') {
      closeWidget();
    }
  };
</script>

<svelte:window onmessage={onMessage} />

{#if frame}
  <!-- Keep the content so that the iframe is not destroyed when the modal is closed -->
  <Modal bind:open={() => !!widgetRequest.current, setOpen} keepContent>
    <!-- A new frame loads the widget again with new settings -->
    {#key frame}
      <iframe
        bind:this={iframe}
        src={frame.url}
        id="imagekit-iframe"
        title={_('cloud_storage.imagekit.iframe_title')}
        allow="clipboard-write; storage-access"
        sandbox="allow-same-origin allow-scripts allow-forms allow-modals allow-popups
          allow-popups-to-escape-sandbox allow-downloads allow-storage-access-by-user-activation
          allow-top-navigation-by-user-activation"
        onload={({ currentTarget }) => sendSettings(currentTarget.contentWindow, frame.settings)}
      >
      </iframe>
    {/key}
  </Modal>
{/if}

<style>
  iframe {
    display: block;
    width: calc(100% - 32px);
    height: calc(100% - 32px);
    border: none;
  }

  /* Avoid scrolling issue https://github.com/sveltia/sveltia-cms/issues/824 */
  :global(dialog[inert]) > iframe {
    display: none;
  }
</style>
