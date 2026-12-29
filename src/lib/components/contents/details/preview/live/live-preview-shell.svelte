<!--
  @component
  Lay out the live preview. The frame is kept, hidden, while it has nothing to show, as the
  built-in preview is shown instead: a page that isn’t live must not look like a preview.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import LivePreviewErrors from '$lib/components/contents/details/preview/live/live-preview-errors.svelte';
  import PreviewViewport from '$lib/components/contents/details/preview/preview-viewport.svelte';

  /**
   * @import { Snippet } from 'svelte';
   * @import { InternalLocaleCode } from '$lib/types/private';
   * @import { PreviewError } from '$lib/services/contents/editor/live-preview/worker-client';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {'connecting' | 'live' | 'unavailable'} status Whether the preview is up.
   * @property {PreviewError} [error] What keeps the preview from being up to date.
   * @property {Snippet} fallback Built-in preview.
   * @property {Snippet} frame Preview frame.
   * @property {'redirected' | 'same_origin'} [unavailableReason] What can be the cause when the
   * preview isn’t available.
   */

  /** @type {Props} */
  let { locale, status, error, fallback, frame, unavailableReason } = $props();

  const live = $derived(status === 'live');
</script>

<div role="none" class="live-preview">
  {#if status === 'unavailable'}
    <p role="status" class="notice">
      {_(
        unavailableReason
          ? `live_preview.unavailable_${unavailableReason}`
          : 'live_preview.unavailable',
      )}
    </p>
  {:else if live && error}
    <p role="status" class="notice">{_('live_preview.out_of_date')}</p>
  {:else if !live && !error}
    <!-- Not while there’s an error, which shows the connection has been made -->
    <p role="status" class="notice">{_('live_preview.connecting')}</p>
  {/if}
  {#if error}
    <LivePreviewErrors {locale} {error} />
  {/if}
  {#if !live}
    <div role="none" class="fallback">{@render fallback()}</div>
  {/if}
  <div role="none" class={['frame', { hidden: !live }]} inert={!live}>
    <PreviewViewport {locale}>
      {@render frame()}
    </PreviewViewport>
  </div>
</div>

<style>
  .live-preview {
    display: flex;
    flex-direction: column;
    position: relative;
    height: 100%;
  }

  .notice {
    flex: none;
    margin: 0;
    padding: 4px 16px;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .fallback,
  .frame {
    flex: 1;
    min-height: 0;
  }

  .fallback {
    overflow: auto;
  }

  /* Let the pane scroll the plain built-in preview, which Sync Scrolling relies on */
  .live-preview:has(> .fallback > :global(.entry-preview)) {
    display: block;
    height: auto;
  }

  .hidden {
    position: absolute;
    visibility: hidden;
    overflow: hidden;
    width: 100%;
    height: 0;
  }
</style>
