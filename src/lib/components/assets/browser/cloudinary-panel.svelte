<!--
  @component Cloudinary media library panel component. This is a minimal implementation of the
  Cloudinary Media Library widget embedded in an iframe. It sets up the iframe source URL with
  necessary query parameters and handles communication with the iframe via `postMessage`. This way,
  we don’t need to load the third-party script directly in our application.
  @see https://cloudinary.com/documentation/media_library_widget
  @see https://media-library.cloudinary.com/global/all.js
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, EmptyState } from '@sveltia/ui';
  import { onMount } from 'svelte';

  import {
    activated,
    CONSOLE_BASE_URL,
    consoleLoaded,
    dialogOpen,
    FRAME_ORIGIN,
    getSelectedResources,
    getWidgetConfig,
    isExpectedSource,
    parseMessage,
  } from '$lib/services/integrations/media-libraries/cloud/cloudinary';
  import { openNewTab } from '$lib/services/utils/window';

  /**
   * @import { MediaLibraryAssetKind, SelectedResource } from '$lib/types/private';
   * @import { MediaField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {MediaField} [fieldConfig] File/Image field configuration.
   * @property {MediaLibraryAssetKind} [kind] Asset kind.
   * @property {boolean} [multiple] Whether to allow selecting multiple assets.
   * @property {boolean} [hidden] Whether the panel is hidden.
   * @property {(resources: SelectedResource[]) => void} onSelect Custom `Select` event handler.
   */

  /** @type {Props} */
  let { fieldConfig, kind, multiple = false, hidden = false, onSelect } = $props();

  /**
   * Get the frame of the Cloudinary Media Library. It’s looked up each time, as the iframe
   * component may render or replace the frame after this panel is mounted.
   * @returns {HTMLIFrameElement | null} Frame, if rendered.
   */
  const getFrame = () => document.querySelector('iframe#cloudinary-iframe');

  /**
   * Send configuration message to the Cloudinary Media Library iframe.
   */
  const sendMessage = () => {
    const iframe = getFrame();

    const data = {
      type: 'ML_WIDGET_SHOW',
      data: {
        mlId: iframe?.dataset?.mlId,
        config: getWidgetConfig({ fieldConfig, kind, multiple }),
      },
    };

    // eslint-disable-next-line no-console
    console.debug('Cloudinary Panel sending message:', data);

    iframe?.contentWindow?.postMessage(JSON.stringify(data), FRAME_ORIGIN);
  };

  /**
   * Handle messages received from the Cloudinary Media Library iframe. The `consoleLoaded` message
   * is handled by the iframe component instead, as it can arrive before this panel is mounted.
   * @param {MessageEvent} event The message event.
   */
  const onMessage = (event) => {
    const data = parseMessage(event);

    if (!data || !isExpectedSource(event, data.type, getFrame()?.contentWindow)) {
      return;
    }

    // eslint-disable-next-line no-console
    console.debug('Cloudinary Panel received message:', data);

    if (data.type === 'login' && data.consoleDomain) {
      activated.current = true;
      dialogOpen.current = true;
    }

    if (data.type === 'ML_WIDGET_INSERT_DATA') {
      const resources = getSelectedResources(data.data?.assets, fieldConfig);

      // Assets without a usable URL can’t be inserted, so the widget stays open to pick others
      if (!resources.length) {
        return;
      }

      dialogOpen.current = false;
      onSelect(resources);
    }

    if (data.type === 'ML_WIDGET_HIDE') {
      dialogOpen.current = false;
    }
  };

  onMount(() => {
    window.addEventListener('message', onMessage);

    return () => {
      window.removeEventListener('message', onMessage);
    };
  });

  $effect(() => {
    if (consoleLoaded.current) {
      sendMessage();
    }
  });
</script>

{#if !hidden}
  <EmptyState>
    {#if activated.current}
      <Button
        variant="primary"
        label={_('cloud_storage.cloudinary.open_library')}
        onclick={() => {
          dialogOpen.current = true;
        }}
      />
    {:else}
      <Button
        variant="primary"
        label={_('cloud_storage.cloudinary.activate.button_label')}
        onclick={() => {
          // Let the user sign in to Cloudinary first in a separate tab, otherwise third-party
          // cookies in the iframe won’t work, and authentication will fail. Allow `window.opener`
          // so Cloudinary can send the login message back via `postMessage`.
          openNewTab(`${CONSOLE_BASE_URL}/cms_login?cms=true`, { noopener: false });
        }}
      />
      <div role="none">{_('cloud_storage.cloudinary.activate.description')}</div>
    {/if}
  </EmptyState>
{/if}
