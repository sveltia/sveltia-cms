import { buildPreviewData } from '$lib/services/api/preview-data';
import { getVisibleValueSnapshots } from '$lib/services/contents/draft/conditions';
import { getValueMapSnapshots } from '$lib/services/contents/draft/value-map.svelte';

/** @import { EntryDraft } from '$lib/types/private'; */

/**
 * Short-lived cache of {@link buildPreviewData} results, keyed by draft and locale. Building the
 * data walks the whole entry and deep-converts it to Immutable Maps, so when several custom field
 * controls and previews render in response to one change, they should share a computation instead
 * of repeating it.
 *
 * The cache is only valid for the current microtask: the entry draft is mutated in place rather
 * than replaced, so the draft object cannot be used to detect changes, and holding the data any
 * longer would risk serving stale content.
 * @type {Map<EntryDraft, Map<string, ReturnType<typeof buildPreviewData>>>}
 */
const previewDataCache = new Map();
/** Whether a microtask to flush {@link previewDataCache} has already been scheduled. */
let previewDataCacheFlushScheduled = false;

/**
 * Get the preview data for the given draft, reusing the result computed earlier in the same
 * microtask when available.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft entry state.
 * @param {string} args.locale Current locale.
 * @returns {ReturnType<typeof buildPreviewData>} Preview data.
 */
export const getPreviewData = ({ draft, locale }) => {
  const draftCache = previewDataCache.get(draft) ?? new Map();
  const cached = draftCache.get(locale);

  if (cached) {
    // The data comes from every locale, e.g. whether a field is hidden can depend on a value in the
    // default locale, so a control given the cached data has to depend on them all the same
    void getValueMapSnapshots(draft);

    return cached;
  }

  // The shared snapshots are read rather than the value maps themselves, so a control only depends
  // on their versions rather than on every value, and a locale that hasn’t changed isn’t copied.
  // The values of fields hidden by their `condition` option are left out, as they aren’t saved
  const data = buildPreviewData({
    draft: { ...draft, currentValues: getVisibleValueSnapshots(draft) },
    locale: /** @type {any} */ (locale),
  });

  draftCache.set(locale, data);
  previewDataCache.set(draft, draftCache);

  if (!previewDataCacheFlushScheduled) {
    previewDataCacheFlushScheduled = true;

    queueMicrotask(() => {
      previewDataCache.clear();
      previewDataCacheFlushScheduled = false;
    });
  }

  return data;
};
