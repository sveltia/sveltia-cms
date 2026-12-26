<!--
  @component
  YouTube panel of the asset picker, for a Video field. A video link, embed code or ID can be
  pasted. The video is then looked up, and selected unless it turns out to be unavailable. A lookup
  in progress is cancelled once the input is changed or the panel is gone. Below, videos can be
  searched for. Picking one takes over the selection from the pasted video, and vice versa.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { EmptyState, TextInput } from '@sveltia/ui';
  import { onDestroy } from 'svelte';

  import YouTubeSearch from '$lib/components/assets/browser/youtube-search.svelte';
  import { fetchYouTubeVideoInfo } from '$lib/services/integrations/media-libraries/youtube';
  import {
    formatYouTubeVideo,
    getYouTubeThumbnailURL,
    parseYouTubeVideo,
  } from '$lib/services/utils/media/video/youtube';

  /**
   * @import { SelectedResource } from '$lib/types/private';
   * @import { YouTubeOutputFormat } from '$lib/types/public';
   * @import { YouTubeVideo } from '$lib/services/utils/media/video/youtube';
   */

  /**
   * @typedef {object} Props
   * @property {YouTubeOutputFormat} [format] Format of the selected value.
   * @property {(resources: SelectedResource[]) => void} onSelect Called with the video selected, or
   * an empty list once it no longer is.
   * @property {boolean} [multiple] Whether to allow selecting multiple search results.
   */

  /** @type {Props} */
  let { format = 'url', multiple = false, onSelect } = $props();

  /** How long to wait for the typing to stop before the video is looked up, in milliseconds. */
  const DEBOUNCE_DELAY = 300;

  const id = $props.id();

  let input = $state('');
  /**
   * State of the lookup. `unverified` means it failed for a reason that doesn’t tell anything about
   * the video, such as a network error.
   * @type {'empty' | 'invalid' | 'checking' | 'ready' | 'unverified' | 'unavailable'}
   */
  let status = $state('empty');
  /**
   * Video found in the input.
   * @type {{ id: string, title: string, authorName: string } | undefined}
   */
  let video = $state();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {AbortController | undefined} */
  let controller;
  let selected = false;
  /**
   * IDs of the videos picked from the search results.
   * @type {string[]}
   */
  let pickedIds = $state([]);

  /**
   * Cancel the lookup in progress, if any, and deselect the video.
   */
  const reset = () => {
    clearTimeout(timer);
    controller?.abort();
    video = undefined;

    if (selected) {
      selected = false;
      onSelect([]);
    }
  };

  /**
   * Select the videos picked from the search results, in place of the pasted one.
   * @param {string[]} ids Video IDs.
   */
  const onPick = (ids) => {
    pickedIds = ids;

    if (ids.length) {
      // Cancel the lookup, and clear the pasted value and its status
      clearTimeout(timer);
      controller?.abort();
      input = '';
      status = 'empty';
      video = undefined;
      selected = false;
    }

    onSelect(ids.map((videoId) => ({ url: formatYouTubeVideo({ id: videoId }, format) })));
  };

  /**
   * Look up a video, and select it unless it’s unavailable.
   * @param {YouTubeVideo} parsed Video.
   * @param {AbortSignal} signal Signal to cancel the lookup.
   */
  const lookUp = async (parsed, signal) => {
    /** @type {{ title: string, authorName: string } | undefined} */
    let info;
    let failed = false;

    try {
      info = await fetchYouTubeVideoInfo(parsed.id, { signal });
    } catch {
      failed = true;
    }

    // The input has been changed, or the panel removed, in the meantime
    if (signal.aborted) {
      return;
    }

    if (!failed && !info) {
      status = 'unavailable';

      return;
    }

    status = failed ? 'unverified' : 'ready';
    video = { id: parsed.id, title: info?.title ?? '', authorName: info?.authorName ?? '' };
    selected = true;
    onSelect([{ url: formatYouTubeVideo(parsed, format) }]);
  };

  /**
   * Parse the input, and look up the video once the typing has stopped.
   */
  const onInput = () => {
    reset();

    const parsed = parseYouTubeVideo(input, { allowId: true });

    if (!parsed) {
      status = input.trim() ? 'invalid' : 'empty';

      return;
    }

    // The pasted video takes over from the search results
    if (pickedIds.length) {
      pickedIds = [];
      onSelect([]);
    }

    status = 'checking';
    controller = new AbortController();

    const { signal } = controller;

    timer = setTimeout(() => {
      lookUp(parsed, signal);
    }, DEBOUNCE_DELAY);
  };

  onDestroy(() => {
    clearTimeout(timer);
    controller?.abort();
  });
</script>

<div role="none" class="youtube-panel">
  <EmptyState>
    <div role="none" id="{id}-label">{_('assets_dialog.youtube.enter_link')}</div>
    <TextInput dir="ltr" bind:value={input} flex aria-labelledby="{id}-label" oninput={onInput} />
    <div role="status" class={['status', { warning: status === 'unavailable' }]}>
      {#if status !== 'empty'}
        {_(`assets_dialog.youtube.${status}`)}
      {/if}
    </div>
    {#if video}
      <div role="group" class="card" aria-labelledby="{id}-title">
        <img src={getYouTubeThumbnailURL(video.id)} alt="" width="160" height="120" />
        <div role="none" class="details">
          <div role="none" class="title" id="{id}-title" dir="auto">{video.title || video.id}</div>
          <div role="none" class="channel" dir="auto">{video.authorName}</div>
        </div>
      </div>
    {/if}
  </EmptyState>
  <YouTubeSearch {multiple} selectedIds={pickedIds} {onPick} />
</div>

<style>
  .youtube-panel {
    overflow-y: auto;
    height: 100%;

    :global(.empty-state) {
      height: auto;
    }
  }

  .status {
    font-size: var(--sui-font-size-sm);

    &.warning {
      color: var(--sui-color-error-text);
    }
  }

  .card {
    display: flex;
    gap: 12px;
    align-items: center;
    max-width: 100%;
    text-align: start;

    img {
      flex: none;
      object-fit: cover;
      border-radius: var(--sui-control-md-border-radius);
    }
  }

  .details {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .title {
    font-weight: var(--sui-font-weight-bold);
  }

  .channel {
    font-size: var(--sui-font-size-sm);
    color: var(--sui-color-text-secondary);
  }
</style>
