<!--
  @component Modal dialog holding the iframe of a cloud storage service’s own media library widget,
  used for the services whose API doesn’t allow access from the browser. The iframe is kept while
  the dialog is closed, so the user stays signed in and the widget doesn’t have to load again.
  Changing `key` replaces the iframe with a new one. Other props are set on the iframe.
-->
<script>
  import { Modal } from '@sveltia/ui';

  /**
   * @import { HTMLIframeAttributes } from 'svelte/elements';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {HTMLIFrameElement} [iframe] The iframe element.
   * @property {any} [key] Value whose change replaces the iframe with a new one.
   * @property {string} title Accessible name of the iframe.
   */

  /** @type {Props & Omit<HTMLIframeAttributes, 'title'>} */
  let { open = $bindable(false), iframe = $bindable(), key = undefined, ...rest } = $props();
</script>

<!-- Keep the content so that the iframe is not destroyed when the modal is closed -->
<Modal bind:open keepContent>
  {#key key}
    <iframe bind:this={iframe} {...rest}></iframe>
  {/key}
</Modal>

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
