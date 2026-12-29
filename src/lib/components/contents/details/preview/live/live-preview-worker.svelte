<!--
  @component
  Show the pages a renderer worker renders, in a frame where scripts don’t run.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import LivePreviewShell from '$lib/components/contents/details/preview/live/live-preview-shell.svelte';
  import { fileCacheRevision } from '$lib/services/backends/file-cache-revision';
  import { toRepoPath } from '$lib/services/backends/root-dir';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getRendererClient } from '$lib/services/contents/editor/live-preview/client';
  import { buildRenderMessage } from '$lib/services/contents/editor/live-preview/draft-data';
  import { createFrameController } from '$lib/services/contents/editor/live-preview/frame';
  import {
    clickThroughOverlay,
    scrollThroughOverlay,
  } from '$lib/services/contents/editor/live-preview/interaction';
  import { getFileListState } from '$lib/services/contents/editor/live-preview/saved-files';
  import { createPreviewUpdater } from '$lib/services/contents/editor/live-preview/updater';

  /**
   * @import { Snippet } from 'svelte';
   * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
   * @import { PreviewUpdate } from '$lib/services/contents/editor/live-preview/updater';
   * @import { PreviewError } from '$lib/services/contents/editor/live-preview/worker-client';
   */

  /**
   * @typedef {object} Props
   * @property {string} rendererURL URL of the renderer worker.
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {Snippet} fallback Built-in preview.
   * @property {(iframe: HTMLIFrameElement) => void} [onFrameLoad] Function called with the preview
   * iframe once its content has been loaded.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { rendererURL, locale, fallback, onFrameLoad } = $props();

  // The worker is started once, and doesn’t change while the preview is open
  // svelte-ignore state_referenced_locally
  const client = getRendererClient(rendererURL);

  /** @type {HTMLIFrameElement | undefined} */
  let iframe = $state();
  /** @type {'connecting' | 'live' | 'unavailable'} */
  let status = $state('connecting');
  /** @type {PreviewError | undefined} */
  let error = $state.raw();
  let overlayNeeded = $state(false);
  /** @type {ReturnType<typeof createFrameController> | undefined} */
  let controller;
  /** @type {{ x: number, y: number } | undefined} */
  let touch;

  const updater = createPreviewUpdater({
    /**
     * Get the draft.
     * @returns {EntryDraft | null | undefined} Entry draft.
     */
    getDraft: () => entryDraft.current,
    /**
     * Get the locale.
     * @returns {InternalLocaleCode} Locale.
     */
    getLocale: () => locale,
    /**
     * Check whether there’s a renderer. Without one, there is nothing to ask until the preview is
     * opened again.
     * @returns {boolean} Result.
     */
    isReady: () => !!controller && status !== 'unavailable',
    /**
     * Render the draft and show the page.
     * @param {PreviewUpdate} update Update.
     */
    show: async ({ draft, data, isLatest }) => {
      const result = await client.render(buildRenderMessage(data), {
        entry: draft.originalEntry,
        movedFolders: data.movedFolders,
      });

      if (!controller || !isLatest() || result.type === 'outdated') {
        return;
      }

      if (result.type === 'unavailable') {
        status = 'unavailable';
        // The built-in preview isn’t the one an earlier error was about
        error = undefined;
      } else if (result.type === 'error') {
        // The renderer gives the paths of the issues from the repository root
        error = { ...result, path: toRepoPath(data.path) };
      } else {
        const shown = await controller.show({
          html: result.html,
          // The renderer and its files are on the CMS’s origin, unlike the site at `site_url`
          pageURL: new URL(data.url, window.location.origin).href,
          assets: data.assets,
          movedFolders: data.movedFolders,
          entry: draft.originalEntry,
        });

        if (shown && isLatest()) {
          status = 'live';
          error = undefined;
        }
      }
    },
    /**
     * Say what keeps the preview from being up to date.
     * @param {PreviewError} problem Error.
     */
    onError: (problem) => {
      error = problem;
    },
  });

  $effect(() => {
    /* v8 ignore next 3 -- the frame is bound before the effects run */
    if (!iframe) {
      return undefined;
    }

    controller = createFrameController({
      iframe,
      locale,
      /**
       * Let Scroll Synchronization follow the frame.
       */
      onLoad: () => {
        onFrameLoad?.(/** @type {HTMLIFrameElement} */ (iframe));
      },
      /**
       * Cover the frame if its events can’t be listened to.
       * @param {boolean} needed Whether an overlay is needed.
       */
      onOverlayNeeded: (needed) => {
        overlayNeeded = needed;
      },
    });

    return () => {
      controller?.destroy();
      controller = undefined;
      updater.stop();
    };
  });

  $effect(() => {
    updater.follow();
  });

  // The worker has to know the saved files and their paths, and changes to them can change pages
  $effect(() => {
    // Reading the stores of the listed files, entries and assets included, tracks them
    void getFileListState();
    void fileCacheRevision.current;
    client.syncFiles();
    updater.schedule();
  });
</script>

<LivePreviewShell {locale} {status} {error} {fallback}>
  {#snippet frame()}
    <div role="none" class="frame-host">
      <iframe title={_('content_preview')} sandbox="allow-same-origin" bind:this={iframe}></iframe>
      {#if overlayNeeded}
        <!-- The keyboard reaches the frame itself, so the overlay is for the pointer only -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div
          role="none"
          class="overlay"
          onclick={(event) => {
            clickThroughOverlay({
              event,
              iframe: /** @type {HTMLIFrameElement} */ (iframe),
              locale,
            });
          }}
          onwheel={(event) => {
            const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;

            scrollThroughOverlay({
              iframe: /** @type {HTMLIFrameElement} */ (iframe),
              point: event,
              deltaX: event.deltaX * unit,
              deltaY: event.deltaY * unit,
            });
          }}
          ontouchstart={({ touches: [{ clientX, clientY }] }) => {
            touch = { x: clientX, y: clientY };
          }}
          ontouchmove={({ touches: [{ clientX, clientY }] }) => {
            /* v8 ignore next 3 -- a touch always starts first */
            if (!touch) {
              return;
            }

            scrollThroughOverlay({
              iframe: /** @type {HTMLIFrameElement} */ (iframe),
              point: { clientX, clientY },
              deltaX: touch.x - clientX,
              deltaY: touch.y - clientY,
            });
            touch = { x: clientX, y: clientY };
          }}
        ></div>
      {/if}
    </div>
  {/snippet}
</LivePreviewShell>

<style>
  .frame-host {
    position: relative;
    height: 100%;
  }

  iframe {
    display: block;
    border: none;
    width: 100%;
    height: 100%;
    background-color: #fff; /* A page without a background is white in a browser */
  }

  .overlay {
    position: absolute;
    inset: 0;
    touch-action: none;
  }
</style>
