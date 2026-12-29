/**
 * The drafts of the files an entry is made of: the main file’s draft, which holds the others in
 * `companionFiles`, and one for each companion file given with the `companion_files` option of the
 * collection. An entry without companion files only has the main draft.
 */

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

/**
 * Name the main file goes by among the files of an entry.
 */
export const MAIN_FILE = '';

/**
 * Get the drafts of every file of an entry, the main one first.
 * @param {EntryDraft} draft Main draft.
 * @returns {{ name: string, draft: EntryDraft }[]} Files.
 */
export const getFileDrafts = (draft) => [
  { name: MAIN_FILE, draft },
  ...(draft.companionFiles ?? []),
];

/**
 * Get the draft of the file shown in the editor.
 * @param {EntryDraft | null | undefined} draft Main draft.
 * @returns {EntryDraft | null | undefined} Draft of the active file.
 */
export const getActiveFileDraft = (draft) =>
  draft?.companionFiles?.find(({ name }) => name === draft.activeFile)?.draft ?? draft;

/**
 * Make the companion file drafts hold the same list of pending entries as the main draft: the
 * entries created or edited from a Relation field in any of the files. They’re saved along with the
 * entry, so a value picked in one file can be picked in another, and two of them can’t take the
 * same slug.
 * @param {EntryDraft} draft Main draft. Its companion file drafts are modified in place.
 */
export const sharePendingEntries = (draft) => {
  (draft.companionFiles ?? []).forEach(({ draft: fileDraft }) => {
    fileDraft.pendingEntries = draft.pendingEntries;
  });
};
