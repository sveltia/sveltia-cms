import { createDebouncer } from '$lib/services/contents/editor/live-preview/debounce';
import { getPreviewData } from '$lib/services/contents/editor/live-preview/draft-data';
import { trackDraft } from '$lib/services/contents/editor/live-preview/track.svelte';
import { createLatestGuard } from '$lib/services/utils/scheduling';

/**
 * @import { PreviewData } from '$lib/services/contents/editor/live-preview/draft-data';
 * @import { PreviewError } from '$lib/services/contents/editor/live-preview/worker-client';
 * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
 */

/**
 * @typedef {object} PreviewUpdate
 * @property {EntryDraft} draft Entry draft.
 * @property {PreviewData & { url: string }} data What’s previewed, which has a page.
 * @property {() => boolean} isLatest Whether no other update has started since, to be checked after
 * anything asynchronous.
 */

/**
 * Create what keeps a live preview up to date with the entry draft, however the page is made. Edits
 * are waited out, and an update that a later one has overtaken is dropped.
 * @param {object} args Arguments.
 * @param {() => EntryDraft | null | undefined} args.getDraft Get the entry draft.
 * @param {() => InternalLocaleCode} args.getLocale Get the pane’s locale.
 * @param {() => boolean} args.isReady Whether there’s a frame to update.
 * @param {(update: PreviewUpdate) => Promise<void>} args.show Function to show the draft.
 * @param {(error: PreviewError) => void} args.onError Function called with what keeps the preview
 * from being up to date.
 * @returns {{ schedule: () => void, follow: () => void, stop: () => void }} Updater.
 */
export const createPreviewUpdater = ({ getDraft, getLocale, isReady, show, onError }) => {
  const latest = createLatestGuard();

  /**
   * Show the draft as it is now.
   */
  const update = async () => {
    const draft = getDraft();

    if (!draft || !isReady()) {
      return;
    }

    const isLatest = latest.next();

    try {
      const { url, ...data } = await getPreviewData({ draft, locale: getLocale() });

      if (!isLatest()) {
        return;
      }

      if (url === undefined) {
        onError({ code: 'no-url' });

        return;
      }

      await show({ draft, data: { ...data, url }, isLatest });
    } catch (/** @type {any} */ ex) {
      // eslint-disable-next-line no-console
      console.error(ex);

      if (isLatest()) {
        onError({ code: 'render-failed', message: ex.message });
      }
    }
  };

  const { schedule, cancel } = createDebouncer(update);

  return {
    schedule,
    /**
     * Schedule an update, and have the effect calling this run again when the draft changes.
     */
    follow: () => {
      const draft = getDraft();

      if (draft) {
        trackDraft(draft);
      }

      schedule();
    },
    /**
     * Drop the scheduled update and the one being made, as the frame is gone.
     */
    stop: () => {
      cancel();
      latest.next();
    },
  };
};
