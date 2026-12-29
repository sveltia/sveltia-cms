/**
 * The link from the draft of a companion file to the draft of the main file it’s edited along with.
 * It’s kept here rather than on the draft, which would make the drafts refer to each other in a
 * cycle. This module has no dependencies, so anything can use it.
 */

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

/**
 * Main drafts keyed by the companion file drafts.
 * @type {WeakMap<EntryDraft, EntryDraft>}
 */
const hostDrafts = new WeakMap();

/**
 * Link a companion file draft to the main draft.
 * @param {EntryDraft} fileDraft Companion file draft.
 * @param {EntryDraft} hostDraft Main draft.
 */
export const setHostDraft = (fileDraft, hostDraft) => {
  hostDrafts.set(fileDraft, hostDraft);
};

/**
 * Get the draft that stands for the whole entry: the main draft for a companion file draft, or the
 * given draft itself. What holds for the entry as a whole, e.g. whether it’s read-only, is taken
 * from it.
 * @template {EntryDraft | null | undefined} T
 * @param {T} draft Entry draft.
 * @returns {T} Main draft.
 */
export const getHostDraft = (draft) => /** @type {T} */ ((draft && hostDrafts.get(draft)) ?? draft);
