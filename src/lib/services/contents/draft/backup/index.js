import { cmsConfigVersion } from '$lib/services/config';
import {
  isDraftConfigReadonly,
  isDraftLockedByOthers,
  isDraftReadonly,
} from '$lib/services/config/readonly';
import { getDraftValues } from '$lib/services/contents/draft';
import { adaptBackup } from '$lib/services/contents/draft/backup/adapt';
import {
  getCompanionBackups,
  restoreCompanionBackups,
} from '$lib/services/contents/draft/backup/companion-files';
import { getBackupSlug, parseBackupKey } from '$lib/services/contents/draft/backup/keys';
import { restoreBackup } from '$lib/services/contents/draft/backup/restore';
import {
  deleteBackup,
  getBackup,
  isBackupAvailable,
  putBackup,
} from '$lib/services/contents/draft/backup/storage';
import { isEntryModified } from '$lib/services/contents/draft/entry-modified';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createDeepState, getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import { EntryDraft, EntryDraftBackup } from '$lib/types/private';
 */

/**
 * @type {number | NodeJS.Timeout}
 */
let backupTimeout = 0;
/**
 * Draft whose backup is scheduled by {@link scheduleBackup}.
 * @type {EntryDraft | undefined}
 */
let scheduledDraft;
/**
 * Incremented as each draft is checked for a backup by {@link restoreBackupIfNeeded}, so only the
 * latest check can ask about its backup, even if an earlier one is slower to look it up.
 */
let restoreCheckCount = 0;

/**
 * Default for {@link backupToastState}.
 */
const BACKUP_TOAST_DEFAULT_STATE = {
  saved: false,
  restored: false,
  deleted: false,
};

/**
 * State of the dialog that asks whether to restore a backup. `outdated` tells that the CMS
 * configuration has been changed since the backup was made.
 * @type {{ current: { show: boolean, timestamp?: Date, outdated?: boolean,
 * resolve?: (value?: boolean) => void } }}
 */
export const restoreDialogState = createDeepState({ show: false });

/**
 * @type {{ current: { saved: boolean, restored: boolean, deleted: boolean } }}
 */
export const backupToastState = createDeepState({ ...BACKUP_TOAST_DEFAULT_STATE });

/**
 * Check whether a backup was made with another version of the CMS configuration. Its values may not
 * fit the fields the collection has now, so the user is warned before it’s restored.
 * @param {EntryDraftBackup} backup Backup.
 * @returns {boolean} Result.
 */
const isOutdatedBackup = ({ cmsConfigVersion: version }) => version !== cmsConfigVersion.current;

/**
 * Get the backup of the given draft, if there is one. A backup made from another entry than the one
 * the draft is for is ignored: its values belong to that entry, and restoring it would also put the
 * draft on that entry, so a save would write to the other entry’s file. Such a backup can be one
 * stored under the slug before the backups of existing entries were keyed by their `subPath`. It’s
 * left alone, as it’s not this draft’s to discard.
 * @param {EntryDraft} draft Draft.
 * @returns {Promise<EntryDraftBackup | null>} Backup.
 */
const getDraftBackup = async (draft) => {
  const backup = await getBackup(draft.collectionName, getBackupSlug(draft));
  // Missing from a backup of a new entry, and from one taken before the base entry was stored
  const baseSubPath = backup?.baseEntry?.subPath;

  if (baseSubPath !== undefined && baseSubPath !== draft.originalEntry?.subPath) {
    return null;
  }

  return backup;
};

/**
 * Check if the given draft is for an existing entry stored in a file with the other entries of the
 * collection. Its slug is its position in the array, which another entry can take after a reorder
 * or a deletion, so a backup stored under it could be restored to the wrong entry.
 * @param {EntryDraft} draft Draft.
 * @returns {boolean} Result.
 */
const isArrayItemDraft = ({ originalEntry }) => originalEntry?.arrayIndex !== undefined;

/**
 * Backup the entry draft to IndexedDB.
 * @param {EntryDraft} draft Draft.
 */
export const saveBackup = async (draft) => {
  // Skip if the user hasn’t manually interacted with the editor, so that only programmatic changes,
  // e.g. Lexical markdown reformatting, don’t trigger a backup
  if (!(prefs.useDraftBackup ?? true) || !draft.interacted || isArrayItemDraft(draft)) {
    return;
  }

  /** @type {boolean | undefined} */
  let modified;

  /**
   * Check, once, whether the draft has been modified.
   * @returns {boolean} Result.
   */
  const isModified = () => {
    modified ??= isEntryModified(draft);

    return modified;
  };

  // Nothing is backed up, or deleted, while the draft is read-only, e.g. while the user is asked
  // whether to restore a backup, which a click in the editor mustn’t delete. The exception is
  // someone else taking over the entry, which makes the draft read-only, but the changes made until
  // then are still backed up, so they aren’t lost. An unchanged draft of an entry someone else is
  // editing keeps the backup of earlier changes until it can be edited again
  if (
    isDraftLockedByOthers(draft)
      ? !!draft.restorePending || isDraftConfigReadonly(draft) || !isModified()
      : isDraftReadonly(draft)
  ) {
    return;
  }

  const { collectionName, isNew, originalEntry, pendingEntries = [] } = draft;
  const slug = getBackupSlug(draft);

  if (isModified()) {
    const companionFiles = getCompanionBackups(draft);

    /** @type {EntryDraftBackup} */
    const backup = {
      timestamp: new Date(),
      cmsConfigVersion: /** @type {string} */ (cmsConfigVersion.current),
      collectionName,
      slug,
      ...getDraftValues(draft),
      // The entries hold `File` objects among their changes, so a JSON round trip won’t do
      pendingEntries: getSnapshot(pendingEntries),
      ...(companionFiles.length ? { companionFiles } : {}),
      // The version of an existing entry the edits were made to, so a restore can tell whether
      // someone else has changed the entry since
      ...(!isNew && originalEntry ? { baseEntry: getSnapshot(originalEntry) } : {}),
    };

    await putBackup(backup);
  } else {
    const backup = await getBackup(collectionName, slug);

    if (backup) {
      await deleteBackup(collectionName, slug);
    }
  }
};

/**
 * Drop the backup check of the draft open so far, which a new draft replaces or the closed editor
 * leaves behind: close its restore dialog, if any, and keep a lookup still under way from opening
 * one. The dialog doesn’t block the editor, so the draft it was opened for may have been replaced,
 * e.g. when the user has reloaded the entry.
 * @returns {number} Number identifying the new check, if any.
 */
export const cancelRestoreCheck = () => {
  // Without an answer, which leaves the backup alone
  if (restoreDialogState.current.show) {
    restoreDialogState.current.show = false;
    restoreDialogState.current.resolve?.();
  }

  restoreCheckCount += 1;

  return restoreCheckCount;
};

/**
 * Ask the user whether to restore a backup, and wait for the answer.
 * @param {object} args Arguments.
 * @param {Date} args.timestamp Time of the backup.
 * @param {boolean} args.outdated Whether to warn that the CMS configuration has been changed since.
 * @returns {Promise<boolean | undefined>} Whether to restore the backup, or delete it otherwise.
 * `undefined` if the dialog has been closed without an answer.
 */
const askToRestore = ({ timestamp, outdated }) => {
  const { promise, resolve } = Promise.withResolvers();

  restoreDialogState.current = { show: true, timestamp, outdated, resolve };

  return promise;
};

/**
 * Check if a draft backup is available, and restore it if requested by the user. The backup of a
 * new entry is stored under the draft’s own ID, so it’s only found when the user has come back to
 * that very draft, e.g. by opening it from a list of drafts or reloading the page. It’s then
 * restored without asking, unless the CMS configuration has been changed since, which the user is
 * warned about.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft to restore the backup to.
 * @param {boolean} [args.confirmed] Whether the user has already asked for the backup, by opening
 * it from a list of drafts.
 */
export const restoreBackupIfNeeded = async ({ draft, confirmed = false }) => {
  const checkCount = cancelRestoreCheck();
  const { collectionName } = draft;
  const slug = getBackupSlug(draft);
  const expected = confirmed || parseBackupKey(slug).draftId !== undefined;

  // A read-only entry can’t be changed, so leave any backup alone until it can be edited again. If
  // the user has come back for the backup, it’s restored all the same, to be read: the draft may
  // become editable while it’s open, and what’s typed in it then would take the backup’s place
  if (
    !(prefs.useDraftBackup ?? true) ||
    (!expected && isDraftReadonly(draft)) ||
    isArrayItemDraft(draft)
  ) {
    return;
  }

  const backup = await getDraftBackup(draft);

  // Another draft has been opened in the meantime
  if (!backup || checkCount !== restoreCheckCount) {
    return;
  }

  const { timestamp } = backup;
  const outdated = isOutdatedBackup(backup);

  // The dialog doesn’t block the editor, so the user can look through the entry before deciding,
  // but the draft can’t be changed until then
  draft.restorePending = true;

  /** @type {boolean | undefined} */
  let doRestore;

  try {
    // The promise will be resolved once the Restore or Discard button is clicked on the dialog
    doRestore = expected && !outdated ? true : await askToRestore({ timestamp, outdated });

    if (doRestore === undefined) {
      return;
    }

    if (doRestore) {
      const adapted = outdated ? adaptBackup({ backup, draft }) : backup;

      await restoreBackup({ backup: adapted, draft });
      await restoreCompanionBackups({ backup: adapted, draft });
      draft.interacted = true;
    } else {
      await deleteBackup(collectionName, slug);
    }
  } finally {
    // Even if the restore has failed, so the entry doesn’t stay locked
    draft.restorePending = false;
  }

  backupToastState.current = { restored: doRestore, deleted: !doRestore, saved: false };
};

/**
 * Check if the given entry draft’s backup has been saved, and if so, show a toast notification.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 */
export const showBackupToastIfNeeded = async (draft) => {
  if (!(prefs.useDraftBackup ?? true)) {
    return;
  }

  if (!draft || backupToastState.current.saved) {
    return;
  }

  const backup = await getDraftBackup(draft);

  if (backup) {
    backupToastState.current = { restored: false, deleted: false, saved: true };
  }
};

/**
 * Reset {@link backupToastState}.
 */
export const resetBackupToastState = () => {
  backupToastState.current = { ...BACKUP_TOAST_DEFAULT_STATE };
};

/**
 * Drop the backup scheduled by {@link scheduleBackup}, if it hasn’t been made yet.
 */
export const cancelBackup = () => {
  globalThis.clearTimeout(backupTimeout);
  scheduledDraft = undefined;
};

/**
 * Make the backup scheduled by {@link scheduleBackup} now, if any, as the session is about to end,
 * after which there would be nowhere to store it. The store is taken before anything is awaited.
 */
export const flushBackup = async () => {
  const draft = scheduledDraft;

  cancelBackup();

  if (draft) {
    try {
      await saveBackup(draft);
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error('Failed to back up the draft.', ex);
    }
  }
};

/**
 * Schedule a backup of the given entry draft, cancelling any backup scheduled before. The editor
 * calls this whenever the draft changes; the timer avoids typing lag. Call it with no draft when
 * the editor is closed, so that a pending backup of the draft that is gone is dropped as well.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 */
export const scheduleBackup = (draft) => {
  cancelBackup();

  if (draft && isBackupAvailable()) {
    scheduledDraft = draft;
    backupTimeout = globalThis.setTimeout(() => {
      scheduledDraft = undefined;
      saveBackup(draft);
    }, 500);
  }
};
