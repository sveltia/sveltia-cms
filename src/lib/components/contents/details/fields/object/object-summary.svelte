<!--
  @component
  Summary of a collapsed Object field value, List field item or block-mode rich text editor
  component: a thumbnail and a line of text, or content drawn by the caller in place of the text.
-->
<script>
  import { TruncatedText } from '@sveltia/ui';

  import Image from '$lib/components/assets/shared/image.svelte';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @import { Snippet } from 'svelte';
   * @import { MediaFieldSource } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {string} [summary] Summary text.
   * @property {MediaFieldSource} [thumbnail] Thumbnail shown before the summary.
   * @property {Snippet} [summaryContent] Content drawn in place of the summary text.
   * @property {string} [id] `id` of the summary, so the value can be labelled by it.
   * @property {() => void} [onThumbnailError] Function called when the thumbnail fails to load.
   */

  /** @type {Props} */
  let {
    summary = '',
    thumbnail = undefined,
    summaryContent = undefined,
    id = undefined,
    onThumbnailError = undefined,
  } = $props();
</script>

<div role="none" class="summary" {id}>
  {#if thumbnail}
    <Image
      asset={thumbnail.asset}
      src={thumbnail.url}
      variant="icon"
      cover
      onError={onThumbnailError}
    />
  {/if}
  {#if summaryContent}
    {@render summaryContent()}
  {:else}
    <TruncatedText lines={env.isSmallScreen ? 2 : 1}>
      {summary}
    </TruncatedText>
  {/if}
</div>

<style>
  .summary {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
  }
</style>
