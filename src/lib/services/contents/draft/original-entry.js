/**
 * @import { Entry, EntryDraft } from '$lib/types/private';
 */

/**
 * Replace the entry a draft was made from. It’s one of the `STATIC_DRAFT_KEYS`, which aren’t made
 * reactive, and a plain assignment to such a key of a reactive draft is silently ignored.
 * @param {EntryDraft} draft Draft.
 * @param {Entry | undefined} entry Entry.
 */
export const setOriginalEntry = (draft, entry) => {
  Object.defineProperty(draft, 'originalEntry', {
    value: entry,
    writable: true,
    enumerable: true,
    configurable: true,
  });
};
