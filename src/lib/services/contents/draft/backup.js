import { getBlobRegex } from '@sveltia/utils/file';
import { IndexedDB } from '@sveltia/utils/storage';
import equal from 'fast-deep-equal';

import { createDisplayBlobURL } from '$lib/services/assets/info';
import { backend } from '$lib/services/backends';
import { getBackupDatabaseName } from '$lib/services/backends/fs/test-constants';
import { cmsConfigVersion } from '$lib/services/config';
import {
  isDraftConfigReadonly,
  isDraftLockedByOthers,
  isDraftReadonly,
} from '$lib/services/config/readonly';
import { getIndexFileName } from '$lib/services/contents/collection/entries/index-file';
import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import {
  getDraftValues,
  isDraftModified,
  suspendAutoDuplication,
} from '$lib/services/contents/draft';
import { getSavableAssetMetadata } from '$lib/services/contents/draft/asset-metadata';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import { updateObject } from '$lib/services/contents/draft/update/list';
import { hasChildKeys, indexContent } from '$lib/services/contents/entry/content-index';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createDeepState, createRootEffect, getSnapshot } from '$lib/services/utils/state.svelte';
import { isForkEntry } from '$lib/services/workflow/forks';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * EntryDraftBackup,
 * EntryDraftValues,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 */

/**
 * @type {number | NodeJS.Timeout}
 */
let backupTimeout = 0;
/**
 * @type {IndexedDB | null | undefined}
 */
let backupDB = undefined;
/**
 * Name of the database {@link backupDB} was opened for.
 * @type {string | undefined}
 */
let backupDBName = undefined;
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
 * @type {{ current: { show: boolean, timestamp?: Date, resolve?: (value?: boolean) => void } }}
 */
export const restoreDialogState = createDeepState({ show: false });

/**
 * @type {{ current: { saved: boolean, restored: boolean, deleted: boolean } }}
 */
export const backupToastState = createDeepState({ ...BACKUP_TOAST_DEFAULT_STATE });

/**
 * Delete a draft stored in IndexedDB.
 * @param {string} collectionName Collection name.
 * @param {string} [slug] Entry slug. Existing entry only.
 * @returns {Promise<void>} Result.
 */
export const deleteBackup = async (collectionName, slug = '') => {
  await backupDB?.delete([collectionName, slug]);
};

/**
 * Get a draft backup stored in IndexedDB.
 * @param {string} collectionName Collection name.
 * @param {string} [slug] Entry slug. Existing entry only.
 * @returns {Promise<EntryDraftBackup | null>} Backup.
 */
export const getBackup = async (collectionName, slug = '') => {
  /** @type {EntryDraftBackup | undefined} */
  const backup = await backupDB?.get([collectionName, slug]);

  if (!backup) {
    return null;
  }

  if (backup.cmsConfigVersion === cmsConfigVersion.current) {
    return backup;
  }

  // Discard the backup if the CMS configuration has been changed since the backup was created,
  // because there is a risk of data corruption
  await deleteBackup(collectionName, slug);

  return null;
};

/**
 * Get the slug part of the key a draft’s backup is stored under. For an existing entry, it’s the
 * entry’s `subPath`, which is its file path relative to the collection folder, rather than its
 * slug. The collection `path` option, like `{{year}}/{{slug}}`, lets two entries share a slug, as
 * `2023/hello` and `2024/hello` do, and a backup stored under the slug would be offered to,
 * restored to, or deleted with the other entry. The `subPath` is the same as the slug for the
 * common `{{slug}}` path, so the backups stored before the change are still found there.
 * @param {object} draft Draft, or the parts of it the key is made of.
 * @param {EntryDraft['collection']} draft.collection Collection.
 * @param {string} [draft.fileName] Collection file name, if the entry is a collection file.
 * @param {boolean} [draft.isIndexFile] Whether the draft is for a new index file.
 * @param {Entry} [draft.originalEntry] Entry being edited. `undefined` for a new entry.
 * @returns {string} The file name for a collection file, or the entry’s `subPath` for an existing
 * entry. The index file name, e.g. `_index`, for a new index file, which has fields of its own, so
 * its backup mustn’t be offered to a new entry or the other way round. An empty string for any
 * other new entry. An entry from a contributor’s pull request has the pull request number appended,
 * e.g. `hello?_pr=12`, as its backup holds the contributor’s changes and mustn’t be offered to the
 * entry opened from anywhere else, nor be deleted with it.
 */
export const getBackupSlug = ({ collection, fileName, isIndexFile, originalEntry }) => {
  const slug =
    fileName ??
    originalEntry?.subPath ??
    (isIndexFile ? /** @type {string} */ (getIndexFileName(collection)) : '');

  const number = isForkEntry(originalEntry)
    ? /** @type {UnpublishedEntry} */ (originalEntry).workflow.pullRequest.number
    : undefined;

  return number === undefined ? slug : `${slug}?_pr=${number}`;
};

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

  // Nothing is backed up, or deleted, while the draft is read-only, e.g. while the user is asked
  // whether to restore a backup, which a click in the editor mustn’t delete. The exception is
  // someone else taking over the entry, which makes the draft read-only, but the changes made until
  // then are still backed up, so they aren’t lost. An unchanged draft of an entry someone else is
  // editing keeps the backup of earlier changes until it can be edited again
  if (
    isDraftLockedByOthers(draft)
      ? !!draft.restorePending || isDraftConfigReadonly(draft) || !isDraftModified(draft)
      : isDraftReadonly(draft)
  ) {
    return;
  }

  const { collectionName, isNew, originalEntry, pendingEntries = [] } = draft;
  const slug = getBackupSlug(draft);

  if (isDraftModified(draft)) {
    /** @type {EntryDraftBackup} */
    const backup = {
      timestamp: new Date(),
      cmsConfigVersion: /** @type {string} */ (cmsConfigVersion.current),
      collectionName,
      slug,
      ...getDraftValues(draft),
      // The entries hold `File` objects among their changes, so a JSON round trip won’t do
      pendingEntries: getSnapshot(pendingEntries),
      // The version of an existing entry the edits were made to, so a restore can tell whether
      // someone else has changed the entry since
      ...(!isNew && originalEntry ? { baseEntry: getSnapshot(originalEntry) } : {}),
    };

    await backupDB?.put(backup);
  } else {
    const backup = await getBackup(collectionName, slug);

    if (backup) {
      await deleteBackup(collectionName, slug);
    }
  }
};

/**
 * Create a new blob URL for every file referenced in the given backup. The old URLs are dead once
 * the page has been reloaded. A file can be a copy of an asset in the repository, e.g. an SVG image
 * copied when the entry was duplicated, so the URLs are made for display.
 * @param {EntryDraftValues} backup Backup to restore.
 * @returns {Promise<Map<File, string>>} New blob URLs keyed by file. A file referenced more than
 * once gets one URL.
 */
const createFileURLs = async ({ currentValues, files }) => {
  /** @type {Set<File>} */
  const referencedFiles = new Set();

  Object.values(currentValues).forEach((valueMap) => {
    Object.values(valueMap).forEach((value) => {
      if (typeof value === 'string') {
        [...value.matchAll(getBlobRegex('g'))].forEach(([blobURL]) => {
          const file = files[blobURL]?.file;

          if (file) {
            referencedFiles.add(file);
          }
        });
      }
    });
  });

  return new Map(
    await Promise.all(
      [...referencedFiles].map(
        async (file) => /** @type {[File, string]} */ ([file, await createDisplayBlobURL(file)]),
      ),
    ),
  );
};

/**
 * Put the draft back on the version of its entry the backup was made from, if the entry has been
 * changed since. The draft has been made from the entry as it is now, so saving the restored edits
 * would otherwise silently undo the other change: the entry would look unchanged since the draft
 * was opened. Now the editor tells the user about the change, and saving asks before overwriting
 * it, as if the draft had been open all along.
 * @param {object} args Arguments.
 * @param {Entry} [args.baseEntry] Entry the backup was made from. Missing from a backup of a new
 * entry, and from one taken before it was introduced.
 * @param {EntryDraft} args.draft Entry draft the backup is restored to.
 */
const restoreBaseEntry = ({ baseEntry, draft }) => {
  const { originalEntry, originalLocales } = draft;

  if (
    !baseEntry ||
    !originalEntry ||
    equal(baseEntry.locales, getSnapshot(originalEntry.locales))
  ) {
    return;
  }

  draft.originalEntry = baseEntry;
  // The locales the entry had then, so a save doesn’t delete a locale added since, which the
  // backup knows nothing about
  draft.originalLocales = Object.fromEntries(
    Object.keys(originalLocales).map((locale) => [locale, !!baseEntry.locales[locale]?.content]),
  );
};

/**
 * Restore a draft backup to the given entry draft. It also restores the values of an entry draft
 * kept elsewhere, e.g. those of an entry added with a quick-add dialog, which is opened again.
 * @param {object} args Arguments.
 * @param {EntryDraftValues & Pick<EntryDraftBackup, 'pendingEntries' | 'baseEntry'>} args.backup
 * Backup to restore.
 * @param {EntryDraft} args.draft Entry draft to restore the backup to.
 */
export const restoreBackup = async ({ backup, draft }) => {
  const {
    baseEntry,
    currentLocales,
    currentPath,
    currentSlugs,
    currentValues,
    files,
    assetMetadata = {},
    pendingEntries = [],
  } = backup;

  // Created up front, because the draft is updated in one go below
  const fileURLs = await createFileURLs(backup);

  suspendAutoDuplication(() => {
    draft.currentLocales = currentLocales;
    draft.currentSlugs = currentSlugs;

    // Missing from a backup taken before the folder was stored, which then leaves the entry where
    // it is
    if (currentPath !== undefined) {
      draft.currentPath = currentPath;
    }

    // The entries created from a Relation field are what the restored values refer to
    draft.pendingEntries = pendingEntries;
    // The metadata edits made to the assets the entry uses, those that can still be saved
    draft.assetMetadata = getSavableAssetMetadata(draft, assetMetadata);

    // Reconcile a stale manual-sort order field. The backup may have been taken before another
    // reorder/renumber operation rewrote this entry’s `order`. For existing entries, prefer the
    // value persisted on the live entry; for new entries, drop the field entirely so
    // `assignManualSortOrder` can compute a fresh value at save time. Without this, restoring an
    // old backup would clobber the latest order with a stale one.
    const orderKey = getOrderFieldKey(draft.collection);

    Object.entries(currentValues).forEach(([locale, valueMap]) => {
      if (orderKey && orderKey in valueMap) {
        const liveOrder = draft.originalEntry?.locales[locale]?.content?.[orderKey];

        if (liveOrder !== undefined) {
          valueMap[orderKey] = liveOrder;
        } else {
          delete valueMap[orderKey];
        }
      }

      Object.entries(valueMap).forEach(([keyPath, value]) => {
        if (typeof value === 'string') {
          [...value.matchAll(getBlobRegex('g'))].forEach(([blobURL]) => {
            const cache = files[blobURL];
            const { file } = cache ?? {};

            if (!cache || !file) {
              return;
            }

            const newURL = /** @type {string} */ (fileURLs.get(file));

            // The first reference to the file decides its upload options
            draft.files[newURL] ??= cache;
            value = value.replaceAll(blobURL, newURL);
          });

          valueMap[keyPath] = value;
        }
      });

      if (draft.currentValues[locale]) {
        // The backup is the whole content, so replace the loaded content rather than merging the
        // backup into it. A merge can only add or overwrite keys, and the flattened keys of a list
        // shift when an item is removed or inserted, so a merge would leave the keys the backup no
        // longer has in place: after removing the first item, the stale trailing keys of every
        // shifted item would be saved as extra nested values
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
      const keys = Object.keys(newValueMap);
      // The loop only overwrites existing keys, so one index built up front stays valid throughout,
      // and the child lookup is constant time instead of a scan per key path
      const index = indexContent(newValueMap);

      keys.forEach((keyPath) => {
        const value = newValueMap[keyPath];

        // Remove an optional object field’s default `null` value when subfields are added
        // @see https://github.com/sveltia/sveltia-cms/issues/840
        if (value === null && hasChildKeys(index, keyPath)) {
          newValueMap[keyPath] = {};
        }
      });

      if (!draft.originalValues[locale]) {
        draft.originalValues[locale] = {};
      }
    });

    // After the order field has been reconciled with the entry as it is now
    restoreBaseEntry({ baseEntry, draft });
  });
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
 * Check if a draft backup is available, and restore it if requested by the user.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft to restore the backup to.
 */
export const restoreBackupIfNeeded = async ({ draft }) => {
  const checkCount = cancelRestoreCheck();

  // A read-only entry can’t be changed, so leave any backup alone until it can be edited again
  if (!(prefs.useDraftBackup ?? true) || isDraftReadonly(draft) || isArrayItemDraft(draft)) {
    return;
  }

  const { collectionName } = draft;
  const slug = getBackupSlug(draft);
  const backup = await getDraftBackup(draft);

  // Another draft has been opened in the meantime
  if (!backup || checkCount !== restoreCheckCount) {
    return;
  }

  const { timestamp } = backup;
  const { promise, resolve } = Promise.withResolvers();

  // The dialog doesn’t block the editor, so the user can look through the entry before deciding,
  // but the draft can’t be changed until then
  draft.restorePending = true;
  restoreDialogState.current = { show: true, timestamp, resolve };

  /** @type {boolean | undefined} */
  let doRestore;

  try {
    // The promise will be resolved once the Restore or Discard button is clicked on the dialog
    doRestore = await promise;

    if (doRestore === undefined) {
      return;
    }

    if (doRestore) {
      await restoreBackup({ backup, draft });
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

createRootEffect(() => {
  // The test backend has no repository, but its drafts are worth backing up all the same, e.g. on
  // the demo site
  const databaseName = getBackupDatabaseName(backend.current);

  if (!databaseName) {
    backupDB = null;
    backupDBName = undefined;

    return;
  }

  // Reopen the database when the backend or repository has changed, e.g. when the user signs in
  // with the local backend after the GitHub backend was selected
  if (databaseName !== backupDBName) {
    backupDBName = databaseName;
    backupDB = new IndexedDB(databaseName, 'draft-backups', {
      keyPath: ['collectionName', 'slug'], // Composite key
    });
  }
});

/**
 * Drop the backup scheduled by {@link scheduleBackup}, if it hasn’t been made yet.
 */
export const cancelBackup = () => {
  globalThis.clearTimeout(backupTimeout);
};

/**
 * Schedule a backup of the given entry draft, cancelling any backup scheduled before. The editor
 * calls this whenever the draft changes; the timer avoids typing lag. Call it with no draft when
 * the editor is closed, so that a pending backup of the draft that is gone is dropped as well.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 */
export const scheduleBackup = (draft) => {
  cancelBackup();

  if (draft && backupDB) {
    backupTimeout = globalThis.setTimeout(() => {
      saveBackup(draft);
    }, 500);
  }
};
