import { getCollection } from '$lib/services/contents/collection';
import {
  isTemplateKey,
  normalizeViewKey,
} from '$lib/services/contents/collection/view/template-keys';
import { getListedEntryValue } from '$lib/services/contents/collection/view/values';
import { getEntrySummary } from '$lib/services/contents/entry/summary';

/**
 * Get the value an entry is sorted, grouped or filtered by in the entry list. This is
 * {@link getListedEntryValue}, plus support for a template key, such as `{{dirname}}` or
 * `{{date | date('YYYY-MM')}}`, which is formatted the way a template column of the table view is,
 * except that any Markdown syntax is kept.
 * This lives apart from `values.js`, which the summary formatter depends on indirectly.
 * @param {Parameters<typeof getListedEntryValue>[0]} args Arguments for `getListedEntryValue()`.
 * @returns {any} Value. `undefined` for a template yielding an empty string.
 */
export const getViewEntryValue = (args) => {
  const { entry, collectionName, key } = args;
  const viewKey = normalizeViewKey(collectionName, key);

  if (!isTemplateKey(viewKey)) {
    return getListedEntryValue({ ...args, key: viewKey });
  }

  const collection = getCollection(collectionName);

  if (!collection) {
    return undefined;
  }

  return (
    getEntrySummary(collection, entry, {
      useTemplate: true,
      template: viewKey,
      useIndexFileLabel: false,
      // Keep a value like the `__drafts__` folder name as is, the same as a plain field value
      sanitized: false,
    }) || undefined
  );
};
