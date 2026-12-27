<!--
  @component
  Load the live preview, showing the built-in preview until it’s there, or if it can’t be.
-->
<script>
  import { livePreviewChunk } from '$lib/services/contents/editor/live-preview-loader';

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

  const LivePreview = $derived(
    livePreviewChunk.loaded.current ? livePreviewChunk.get().LivePreview : undefined,
  );

  $effect(() => {
    /* v8 ignore next 4 -- the chunk is bundled with the tests, so loading can’t fail */
    livePreviewChunk.load().catch((/** @type {Error} */ error) => {
      // eslint-disable-next-line no-console
      console.error(error);
    });
  });
</script>

{#if LivePreview}
  <LivePreview {locale} {fallback} {onFrameLoad} />
{:else}
  {@render fallback()}
{/if}
