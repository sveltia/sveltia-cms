<!--
  @component
  Show the entry’s page, which updates itself with the drafts it’s given.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { untrack } from 'svelte';

  import LivePreviewShell from '$lib/components/contents/details/preview/live/live-preview-shell.svelte';
  import { cmsConfig } from '$lib/services/config';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { highlightEditorField } from '$lib/services/contents/editor/fields';
  import { buildEntryMessage } from '$lib/services/contents/editor/live-preview/draft-data';
  import { createPageConnection } from '$lib/services/contents/editor/live-preview/page-connection';
  import { createPreviewUpdater } from '$lib/services/contents/editor/live-preview/updater';
  import { exitPreviewFullscreenFromPage } from '$lib/services/contents/editor/preview-fullscreen.svelte';
  import { entryEditorSettings } from '$lib/services/contents/editor/settings';

  /**
   * @import { Snippet } from 'svelte';
   * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
   * @import { PreviewUpdate } from '$lib/services/contents/editor/live-preview/updater';
   * @import { PreviewError } from '$lib/services/contents/editor/live-preview/worker-client';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {Snippet} fallback Built-in preview.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { locale, fallback } = $props();

  // The pages are all on the origin of the site, so what kind of frame they need is known upfront
  const base = $derived(cmsConfig.current?._baseURL || window.location.origin);
  /** Whether the page is on the CMS’s origin, so its frame has to be opaque. */
  const opaque = $derived(new URL(base).origin === window.location.origin);

  /** @type {HTMLIFrameElement | undefined} */
  let iframe = $state();
  /** Number of frames that have been replaced, as each one loads a single page. */
  let frameNumber = $state(0);
  /** @type {number[]} When the frame was last replaced for losing its page. */
  let losses = [];
  /** Whether the page keeps being lost, so it’s only loaded again after a change. */
  let givenUp = false;
  /** Whether the frame has been taken to the CMS’s origin, after which nothing is loaded. */
  let escaped = $state(false);
  /** @type {'connecting' | 'live' | 'unavailable'} */
  let status = $state('connecting');
  /** @type {PreviewError | undefined} */
  let error = $state.raw();
  /** @type {ReturnType<typeof createPageConnection> | undefined} */
  let connection;
  /** @type {Record<string, any> | undefined} */
  let message;
  /** @type {string | undefined} */
  let loadedURL;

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
     * Check whether there’s a page to send the draft to.
     * @returns {boolean} Result.
     */
    isReady: () => !!connection,
    /**
     * Send the draft to the page, loading it first.
     * @param {PreviewUpdate} update Update.
     */
    show: async ({ draft, data, isLatest }) => {
      const nextMessage = await buildEntryMessage({ draft, data });

      if (!connection || !isLatest()) {
        return;
      }

      error = undefined;
      message = nextMessage;

      // Put together like the preview links, so a value filled into the path can’t lead elsewhere
      const pageURL = new URL(`${base.replace(/\/$/, '')}/${data.url.replace(/^\//, '')}`).href;

      // A live page updates itself, even once the URL of a new entry changes. Loading the page
      // again is only worth it while it isn’t live
      if (status !== 'live' && pageURL !== loadedURL) {
        // A frame loads one page only, as a new one is what closes the door on the last
        if (loadedURL !== undefined) {
          frameNumber += 1;

          return;
        }

        loadedURL = pageURL;
        givenUp = false;
        status = 'connecting';
        connection.navigate(pageURL);
      } else {
        connection.post(message);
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
    // There’s none once the frame has been removed
    if (!iframe) {
      return undefined;
    }

    const sandboxed = untrack(() => opaque);

    // A new frame has nothing loaded in it
    loadedURL = undefined;
    untrack(() => {
      status = givenUp ? 'unavailable' : 'connecting';
    });

    // The draft effect only loads the page in the first frame
    if (!givenUp) {
      updater.schedule();
    }

    connection = createPageConnection({
      iframe,
      opaque: sandboxed,
      /**
       * Send the draft to a page that can receive it.
       */
      onReady: () => {
        status = 'live';
        connection?.post(/** @type {Record<string, any>} */ (message));
      },
      /**
       * Use the built-in preview instead.
       */
      onTimeout: () => {
        status = 'unavailable';
        // eslint-disable-next-line no-console
        console.warn(
          `The page didn’t say it can receive drafts: ${loadedURL}${
            sandboxed
              ? '\nA page on the CMS’s origin is sandboxed with an opaque origin: its module ' +
                'scripts and fonts need CORS headers, and it can’t use storage or cookies.'
              : ''
          }`,
        );
      },
      /**
       * Replace the frame, taking the page it has been taken to with it.
       */
      onLost: () => {
        const now = performance.now();

        status = 'connecting';
        losses = [...losses.filter((time) => now - time < 120000), now];
        // Not over and over, as a page that redirects itself or keeps saying it’s ready would
        givenUp = losses.length > 3;
        frameNumber += 1;

        if (givenUp) {
          // eslint-disable-next-line no-console
          console.warn(
            `The preview page keeps being lost: ${loadedURL}\n` +
              'It has to answer `sveltia-cms:ping` with `sveltia-cms:pong` over the port, and ' +
              'not reload or navigate away.',
          );
        }
      },
      /**
       * Remove the frame, which mustn’t stay on the CMS’s origin.
       */
      onEscape: () => {
        escaped = true;
        status = 'unavailable';
        connection?.destroy();
        connection = undefined;
        updater.stop();
        // eslint-disable-next-line no-console
        console.warn(
          `The preview page was redirected to the CMS’s origin: ${loadedURL}\n` +
            'Set `site_url` to the URL the site is served from.',
        );
      },
      /**
       * Highlight the field in the editor.
       * @param {string} keyPath Key path.
       */
      onFocus: (keyPath) => {
        highlightEditorField({ locale, keyPath });
      },
      /**
       * Leave fullscreen mode, the only thing the key does while the preview has the focus.
       */
      onEscapeKey: () => {
        exitPreviewFullscreenFromPage(iframe);
      },
    });

    return () => {
      connection?.destroy();
      connection = undefined;
      updater.stop();
    };
  });

  $effect(() => {
    updater.follow();
  });

  /**
   * Scroll the page to the field focused in the editor, if Sync Scrolling is on.
   * @param {FocusEvent} event `focusin` event.
   */
  const scrollToField = ({ target }) => {
    const field = /** @type {HTMLElement | null} */ (
      /** @type {HTMLElement} */ (target).closest?.(
        '.content-editor .pane[data-mode="edit"] .field[data-key-path]',
      ) ?? null
    );

    if (field && entryEditorSettings.current?.syncScrolling) {
      connection?.post({ type: 'sveltia-cms:scroll-to', keyPath: field.dataset.keyPath });
    }
  };

  const unavailableReason = $derived(escaped ? 'redirected' : opaque ? 'same_origin' : undefined);
</script>

<svelte:document onfocusin={scrollToField} />

<LivePreviewShell {locale} {status} {error} {fallback} {unavailableReason}>
  {#snippet frame()}
    {#if !escaped}
      {#key `${opaque} ${frameNumber}`}
        <!-- A page on the CMS’s origin must never have both `allow-same-origin` and scripts -->
        <iframe
          title={_('content_preview')}
          sandbox={opaque
            ? 'allow-scripts allow-forms allow-popups'
            : 'allow-same-origin allow-scripts allow-forms allow-popups'}
          bind:this={iframe}
        ></iframe>
      {/key}
    {/if}
  {/snippet}
</LivePreviewShell>

<style>
  iframe {
    display: block;
    border: none;
    width: 100%;
    height: 100%;
  }
</style>
