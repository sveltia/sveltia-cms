<!--
  @component
  Show the entry’s page, updated as the entry is edited, rendered by a renderer worker if the admin
  page names one, or else by the page itself.
-->
<script>
  import LivePreviewPage from '$lib/components/contents/details/preview/live/live-preview-page.svelte';
  import LivePreviewWorker from '$lib/components/contents/details/preview/live/live-preview-worker.svelte';
  import { getRendererURL } from '$lib/services/contents/editor/live-preview/renderer-url';

  /**
   * @import { Snippet } from 'svelte';
   * @import { InternalLocaleCode } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {Snippet} fallback Built-in preview.
   * @property {(iframe: HTMLIFrameElement) => void} [onFrameLoad] Function called with the preview
   * iframe once its content has been loaded.
   */

  /** @type {Props} */
  let { locale, fallback, onFrameLoad } = $props();

  const rendererURL = getRendererURL();
</script>

{#if rendererURL}
  <LivePreviewWorker {rendererURL} {locale} {fallback} {onFrameLoad} />
{:else}
  <LivePreviewPage {locale} {fallback} />
{/if}
