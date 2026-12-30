import { getValueMapVersion } from '$lib/services/contents/draft/create/versioned-map.svelte';

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

/**
 * Read everything in an entry draft that the files a save would write depend on, so an effect
 * calling this runs again when any of it changes. Nothing is worked out here, as that’s done later,
 * once the edits pause.
 * @param {EntryDraft} draft Entry draft.
 */
export const trackDraft = (draft) => {
  Object.values(draft.currentValues).forEach(getValueMapVersion);
  void JSON.stringify([draft.currentLocales, draft.currentSlugs, draft.slugEditor]);
  void draft.currentPath;
  void draft.pathPicked;
  // Entries created or edited from a Relation field are saved along with the draft
  draft.pendingEntries?.forEach((pendingEntry) => void pendingEntry.changes);
  // The files map holds `File` objects, and a file can be replaced
  Object.values(draft.files).forEach(({ file }) => void file);
  // A companion file that doesn’t exist yet is only written once the user has edited it
  void draft.interacted;
  // The companion files are saved along with the entry
  draft.companionFiles?.forEach(({ draft: fileDraft }) => trackDraft(fileDraft));
};
