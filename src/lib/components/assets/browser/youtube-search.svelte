<!--
  @component
  Search of YouTube in the YouTube panel, with the user’s own YouTube Data API key. Each search
  costs a lot of the key’s quota, so one is only made on Enter or with the Search button, and more
  results only with the Load More button. The results are shown unmodified and in the order YouTube
  returns them, as its developer policies require.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Alert, Button, SecretInput, TextInput } from '@sveltia/ui';
  import { onDestroy } from 'svelte';

  import SimpleImageGridItem from '$lib/components/assets/browser/simple-image-grid-item.svelte';
  import SimpleImageGrid from '$lib/components/assets/browser/simple-image-grid.svelte';
  import { searchYouTubeVideos } from '$lib/services/integrations/media-libraries/youtube/search';
  import {
    YOUTUBE_SERVICE_ID,
    youtubeSearchService,
  } from '$lib/services/integrations/media-libraries/youtube/service';
  import { getApiKey, setApiKey } from '$lib/services/user/api-keys';
  import { getYouTubeThumbnailURL } from '$lib/services/utils/media/video/youtube';
  import { createLatestGuard } from '$lib/services/utils/scheduling';

  /**
   * @import {
   * YouTubeSearchError,
   * YouTubeSearchReason,
   * YouTubeSearchResult,
   * } from '$lib/services/integrations/media-libraries/youtube/search';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [multiple] Whether to allow selecting multiple videos.
   * @property {string[]} [selectedIds] IDs of the selected videos.
   * @property {(ids: string[]) => void} onPick Called with the IDs of the selected videos, in the
   * order they’re listed, once the user changes the selection or it’s gone with the results.
   */

  /** @type {Props} */
  let { multiple = false, selectedIds = [], onPick } = $props();

  const id = $props.id();
  const apiKey = $derived(getApiKey(YOUTUBE_SERVICE_ID));

  let keyInput = $state('');
  let query = $state('');
  /** Query of the results listed, which the next page is requested with. */
  let searchedQuery = $state('');
  /** @type {YouTubeSearchResult[] | undefined} */
  let videos = $state.raw();
  /** @type {string | undefined} */
  let nextPageToken = $state();
  let loading = $state(false);
  /** @type {YouTubeSearchReason | undefined} */
  let error = $state();
  /** @type {AbortController | undefined} */
  let controller;

  /**
   * Guard against a response of an earlier request coming back after a later one.
   */
  const requestGuard = createLatestGuard();

  const showKeyPrompt = $derived(!apiKey || error === 'invalid_key');

  // The app is only shown once its locale is set
  const locale = $derived(/** @type {string} */ (appLocale.current));
  const dateFormatter = $derived(new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }));

  /**
   * Format the publication date of a video.
   * @param {string} date Date in ISO 8601.
   * @returns {string} Formatted date, or an empty string if the date is invalid.
   */
  const formatPublishedDate = (date) => {
    const time = Date.parse(date);

    return Number.isNaN(time) ? '' : dateFormatter.format(time);
  };

  /**
   * Run an action when Enter is pressed, unless it confirms the conversion of an input method.
   * @param {KeyboardEvent} event Event.
   * @param {() => void} action Action.
   */
  const onEnter = (event, action) => {
    if (event.key === 'Enter' && !event.isComposing) {
      action();
    }
  };

  /**
   * Save the key entered.
   */
  const saveKey = () => {
    const value = keyInput.trim();

    if (value) {
      setApiKey(YOUTUBE_SERVICE_ID, value);
      keyInput = '';
      error = undefined;
    }
  };

  /**
   * Get a page of results.
   * @param {string} [pageToken] Token of the next page. A new search without it.
   */
  const load = async (pageToken) => {
    const isLatest = requestGuard.next();

    controller?.abort();
    controller = new AbortController();
    loading = true;
    error = undefined;

    if (!pageToken) {
      videos = undefined;
      nextPageToken = undefined;

      // The picks are gone along with the results
      if (selectedIds.length) {
        onPick([]);
      }
    }

    try {
      const page = await searchYouTubeVideos({
        query: searchedQuery,
        apiKey,
        locale,
        pageToken,
        signal: controller.signal,
      });

      if (!isLatest()) {
        return;
      }

      const listed = videos ?? [];
      // A video can come up again on a later page
      const listedIds = new Set(listed.map((video) => video.id));

      videos = [...listed, ...page.videos.filter((video) => !listedIds.has(video.id))];
      nextPageToken = page.nextPageToken;
      loading = false;
    } catch (ex) {
      if (!isLatest()) {
        return;
      }

      error = /** @type {YouTubeSearchError} */ (ex).reason;
      loading = false;
    }
  };

  /**
   * Search for the terms entered.
   */
  const search = () => {
    const terms = query.trim();

    if (terms && !loading) {
      searchedQuery = terms;
      load();
    }
  };

  /**
   * Handle a change to the selection of a video.
   * @param {string} videoId Video ID.
   * @param {boolean} selected Whether it’s now selected.
   */
  const onSelectionChange = (videoId, selected) => {
    const others = !selected || multiple ? selectedIds.filter((i) => i !== videoId) : [];
    const ids = selected ? [...others, videoId] : others;
    // A selection can only change while the results are listed
    const listed = /** @type {YouTubeSearchResult[]} */ (videos);

    onPick(listed.map((video) => video.id).filter((i) => ids.includes(i)));
  };

  onDestroy(() => {
    requestGuard.next();
    controller?.abort();
  });
</script>

<section class="search" aria-labelledby="{id}-heading">
  <h3 id="{id}-heading">{_('assets_dialog.youtube.search_heading')}</h3>

  {#if showKeyPrompt}
    <p>
      {_('assets_dialog.youtube.no_api_key')}
      <a href={youtubeSearchService.apiKeyURL} target="_blank" rel="noopener noreferrer">
        {_('assets_dialog.youtube.get_api_key')}
      </a>
    </p>
  {/if}
  {#if error}
    <Alert status="error">{_(`assets_dialog.youtube.error_${error}`)}</Alert>
  {/if}
  {#if showKeyPrompt}
    <div role="none" class="row">
      <SecretInput
        bind:value={keyInput}
        flex
        autocomplete="off"
        spellcheck="false"
        ariaLabel={_('prefs.assets.youtube.field_label', { values: { service: 'YouTube' } })}
        onkeydown={(/** @type {KeyboardEvent} */ event) => {
          onEnter(event, saveKey);
        }}
      />
      <Button variant="secondary" label={_('save')} disabled={!keyInput.trim()} onclick={saveKey} />
    </div>
  {:else}
    <div role="search" class="row">
      <TextInput
        bind:value={query}
        flex
        ariaLabel={_('assets_dialog.youtube.search_query')}
        onkeydown={(/** @type {KeyboardEvent} */ event) => {
          onEnter(event, search);
        }}
      />
      <Button
        variant="secondary"
        label={_('assets_dialog.youtube.search')}
        disabled={!query.trim() || loading}
        onclick={search}
      />
    </div>
  {/if}

  <p class="legal">
    <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">
      {_('assets_dialog.youtube.terms')}
    </a>
    <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">
      {_('assets_dialog.youtube.privacy')}
    </a>
  </p>

  <div role="status" class="message">
    {#if loading}
      {_('searching')}
    {:else if videos && !videos.length}
      {_('assets_dialog.youtube.no_results')}
    {/if}
  </div>

  {#if videos?.length}
    <section class="results" aria-labelledby="{id}-results">
      <h4 id="{id}-results">{_('assets_dialog.youtube.results')}</h4>
      <SimpleImageGrid viewType="list" {multiple} kind="video" items={videos} itemKey="id">
        {#snippet renderItem(/** @type {YouTubeSearchResult} */ video)}
          {const date = $derived(formatPublishedDate(video.publishedAt))}
          <SimpleImageGridItem
            value={video.id}
            ariaLabel={video.title || video.id}
            description={[video.channelTitle, date].filter(Boolean).join(', ')}
            viewType="list"
            {multiple}
            selected={selectedIds.includes(video.id)}
            onChange={({ detail: { selected } }) => {
              onSelectionChange(video.id, selected);
            }}
          >
            <img
              class="thumbnail"
              src={getYouTubeThumbnailURL(video.id)}
              alt=""
              width="128"
              height="72"
              loading="lazy"
            />
            <span class="details">
              <span class="title" dir="auto">{video.title || video.id}</span>
              <span class="meta" dir="auto">{video.channelTitle}</span>
              <span class="meta">{date}</span>
            </span>
          </SimpleImageGridItem>
        {/snippet}
      </SimpleImageGrid>
      {#if nextPageToken}
        <div role="none" class="more">
          <Button
            variant="secondary"
            label={_('assets_dialog.youtube.load_more')}
            disabled={loading}
            onclick={() => {
              load(nextPageToken);
            }}
          />
        </div>
      {/if}
    </section>
  {/if}
</section>

<style>
  .search {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px;

    h3,
    h4,
    p {
      margin: 0;
    }

    h3 {
      font-size: var(--sui-font-size-lg);
    }

    h4 {
      font-size: var(--sui-font-size-md);
    }

    @media (width < 768px) {
      padding-inline: 8px;
    }
  }

  .row {
    display: flex;
    gap: 8px;
    align-items: center;

    :global(> :not(button)) {
      flex: auto;
      min-width: 0;
    }
  }

  .legal,
  .message {
    font-size: var(--sui-font-size-sm);
  }

  .legal {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
  }

  .message:empty {
    display: none;
  }

  .more {
    display: flex;
    justify-content: center;
    padding: 8px;
  }

  .thumbnail {
    flex: none;
    object-fit: cover;
    border-radius: var(--sui-control-md-border-radius);

    /* Leave more room for the title */
    @media (width < 768px) {
      width: 80px;
      height: 45px;
    }
  }

  /* Outweigh the list box, which keeps the content of an option from shrinking */
  :global(.search .listbox .option button) .details {
    flex: 1 1 0;
  }

  .details {
    display: flex;
    flex-direction: column;
    min-width: 0;
    text-align: start;
    white-space: normal;
    overflow-wrap: anywhere;
    line-height: var(--sui-line-height-normal);
  }

  .title {
    font-weight: var(--sui-font-weight-bold);
  }

  .meta {
    font-size: var(--sui-font-size-sm);
    color: var(--sui-color-text-secondary);
  }
</style>
