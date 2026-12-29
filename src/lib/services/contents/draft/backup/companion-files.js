/**
 * The companion files of an entry in a draft backup. The backup of the main file holds them in its
 * `companionFiles` property, which is missing from a backup made without any.
 */

import { getDraftValues } from '$lib/services/contents/draft';
import { restoreBackup } from '$lib/services/contents/draft/backup/restore';
import { sharePendingEntries } from '$lib/services/contents/draft/file-drafts';
import { setOriginalEntry } from '$lib/services/contents/draft/original-entry';
import { getCompanionDraftsToSave } from '$lib/services/contents/draft/save/companion-files';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import { CompanionFileBackup, EntryDraft, EntryDraftBackup } from '$lib/types/private';
 */

/**
 * Get the backups of the companion files of a draft that a save would write: every file of a new
 * entry, or the changed files of an existing one.
 * @param {EntryDraft} draft Main draft.
 * @returns {CompanionFileBackup[]} Backups.
 */
export const getCompanionBackups = (draft) => {
  const toSave = new Set(getCompanionDraftsToSave(draft));

  return (draft.companionFiles ?? [])
    .filter(({ draft: fileDraft }) => toSave.has(fileDraft))
    .map(({ name, draft: fileDraft }) => ({
      name,
      ...getDraftValues(fileDraft),
      // The version of an existing file the edits were made to, or a mark that there was none
      ...(fileDraft.originalEntry
        ? { baseEntry: getSnapshot(fileDraft.originalEntry) }
        : { missing: true }),
    }));
};

/**
 * Restore the companion files held in a backup. A file that is no longer configured is left out.
 * @param {object} args Arguments.
 * @param {EntryDraftBackup} args.backup Backup of the main file.
 * @param {EntryDraft} args.draft Main draft.
 */
export const restoreCompanionBackups = async ({ backup, draft }) => {
  await Promise.all(
    (backup.companionFiles ?? []).map(async ({ name, ...fileBackup }) => {
      const fileDraft = draft.companionFiles?.find((file) => file.name === name)?.draft;

      if (!fileDraft) {
        return;
      }

      // The file has been created by someone else since the backup was made. Restore onto a file
      // that wasn’t there, so saving asks before overwriting theirs
      if (fileBackup.missing && fileDraft.originalEntry) {
        setOriginalEntry(fileDraft, undefined);
        fileDraft.isNew = true;
      }

      await restoreBackup({ backup: fileBackup, draft: fileDraft });
      // So a file that doesn’t exist yet is created by the next save
      fileDraft.interacted = true;
    }),
  );

  // Restoring replaces the pending entries of a draft, while the files share those of the main one
  sharePendingEntries(draft);
};
