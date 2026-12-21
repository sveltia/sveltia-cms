import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import { updateObject } from '$lib/services/contents/draft/update/list';
import { hasChildKeys, indexContent } from '$lib/services/contents/entry/content-index';

/**
 * @import { EntryDraft, FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 */

/**
 * Replace the whole content of a locale of the draft with the given values, e.g. those of a backup
 * or of an earlier revision of the entry. The values are taken as they are, but for the manual sort
 * order, which belongs to the entry as it is now: another reorder may have changed it since, and
 * putting back the earlier one would undo that. Call it within `suspendAutoDuplication()`, as it
 * changes many values at once.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FlattenedEntryContent} args.valueMap Values, which may be modified.
 */
export const replaceLocaleValues = ({ draft, locale, valueMap }) => {
  const orderKey = getOrderFieldKey(draft.collection);

  // Prefer the order persisted on the saved entry; for a new entry, drop the field entirely so
  // `assignManualSortOrder` can compute a fresh value at save time
  if (orderKey && orderKey in valueMap) {
    const liveOrder = draft.originalEntry?.locales[locale]?.content?.[orderKey];

    if (liveOrder !== undefined) {
      valueMap[orderKey] = liveOrder;
    } else {
      delete valueMap[orderKey];
    }
  }

  if (draft.currentValues[locale]) {
    // The values are the whole content, so replace the loaded content rather than merging them
    // into it. A merge can only add or overwrite keys, and the flattened keys of a list shift when
    // an item is removed or inserted, so a merge would leave the keys the values no longer have in
    // place: after removing the first item, the stale trailing keys of every shifted item would be
    // saved as extra nested values
    // @see https://github.com/sveltia/sveltia-cms/issues/985
    updateObject(draft.currentValues[locale], valueMap);
  } else {
    draft.currentValues[locale] = createProxy({
      draft,
      locale,
      target: structuredClone(valueMap),
    });
  }

  const newValueMap = draft.currentValues[locale];
  // The loop only overwrites existing keys, so one index built up front stays valid throughout,
  // and the child lookup is constant time instead of a scan per key path
  const index = indexContent(newValueMap);

  Object.keys(newValueMap).forEach((keyPath) => {
    // Remove an optional object field’s default `null` value when subfields are added
    // @see https://github.com/sveltia/sveltia-cms/issues/840
    if (newValueMap[keyPath] === null && hasChildKeys(index, keyPath)) {
      newValueMap[keyPath] = {};
    }
  });

  if (!draft.originalValues[locale]) {
    draft.originalValues[locale] = {};
  }
};
