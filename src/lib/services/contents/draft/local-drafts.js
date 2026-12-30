import { _ } from '@sveltia/i18n';
import { untrack } from 'svelte';

import { goto } from '$lib/services/app/navigation';
import { getCollection } from '$lib/services/contents/collection';
import { isHiddenSingleton } from '$lib/services/contents/collection/admin-singletons';
import {
  getIndexFile,
  getIndexFileName,
  isCollectionIndexFile,
} from '$lib/services/contents/collection/entries/index-file';
import { getCollectionFile, getCollectionFileLabel } from '$lib/services/contents/collection/files';
import { getIdentifierFieldName } from '$lib/services/contents/collection/identifier';
import { backupToastState } from '$lib/services/contents/draft/backup';
import { parseBackupKey } from '$lib/services/contents/draft/backup/keys';
import {
  backupRevision,
  backupStoreId,
  deleteBackup,
  getBackups,
} from '$lib/services/contents/draft/backup/storage';
import { showContentOverlay } from '$lib/services/contents/editor';
import { getEntryEditorPath, getNewEntryPath } from '$lib/services/contents/editor/route';
import {
  findRouteEntry,
  findRouteUnpublishedEntry,
} from '$lib/services/contents/editor/route-entry';
import { getEntrySummary, getEntrySummaryFromContent } from '$lib/services/contents/entry/summary';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createRawState, createRootEffect } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * EntryDraftBackup,
 * InternalCollection,
 * InternalEntryCollection,
 * } from '$lib/types/private';
 */

/**
 * Draft that only exists in this browser: a new entry that hasn’t been saved to the repository, or
 * unsaved edits to an existing entry.
 * @typedef {object} LocalDraft
 * @property {string} key Key the draft is stored under, along with the collection name.
 * @property {string} collectionName Collection name.
 * @property {Date} timestamp Time of the last edit.
 * @property {string} title Title as plain text.
 * @property {string} path Path of the editor that opens the draft.
 * @property {Record<string, any>} state History state that tells the editor to restore the draft.
 */

/**
 * Draft backups stored in this browser, as last read with {@link loadStoredBackups}.
 * @type {{ current: EntryDraftBackup[] }}
 */
export const storedBackups = createRawState(/** @type {EntryDraftBackup[]} */ ([]));

/**
 * Incremented as the backups are read, so a slower earlier read can’t replace a later one.
 */
let loadCount = 0;
/**
 * ID of the backup store {@link storedBackups} were read from.
 * @type {string | undefined}
 */
let loadedStoreId;

// The drafts listed for one user mustn’t be shown to the next one while theirs are being read
createRootEffect(() => {
  const storeId = backupStoreId.current;

  if (loadedStoreId !== undefined && storeId !== loadedStoreId) {
    loadedStoreId = undefined;
    storedBackups.current = [];
  }
});

/**
 * Read the draft backups stored in this browser into {@link storedBackups}. A failure is only
 * logged: the drafts aren’t listed, but the user can still work.
 */
export const loadStoredBackups = async () => {
  loadCount += 1;

  const count = loadCount;
  const storeId = untrack(() => backupStoreId.current);
  /** @type {EntryDraftBackup[]} */
  let backups = [];

  try {
    backups = await getBackups();
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to read the draft backups.', ex);
  }

  // Another user may have signed in while the backups were being read
  if (count === loadCount && storeId === untrack(() => backupStoreId.current)) {
    loadedStoreId = storeId;
    storedBackups.current = backups;
  }
};

/**
 * Keep {@link storedBackups} up to date while the drafts are listed. Call this in an effect: the
 * backups are read again whenever one is stored or deleted, and when the user returns to the
 * browser tab, as a draft can be saved or discarded in another one. The list is out of sight while
 * the editor is open, where a backup is stored every time the user pauses typing, so it waits
 * until the editor is closed.
 * @returns {(() => void) | undefined} Function to stop watching, called by the effect.
 */
export const watchStoredBackups = () => {
  void backupRevision.current;

  if (showContentOverlay.current) {
    return undefined;
  }

  untrack(() => loadStoredBackups());

  /**
   * Read the backups again once the browser tab is visible.
   */
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      loadStoredBackups();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
};

/**
 * Get all the backups, the last edited one first. They include those made with another version of
 * the CMS configuration, which the editor warns about before restoring them.
 * @returns {EntryDraftBackup[]} Backups.
 */
const getAllRestorableBackups = () => {
  if (!(prefs.useDraftBackup ?? true)) {
    return [];
  }

  return storedBackups.current.toSorted((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
};

/**
 * Get the backups of a collection, the last edited one first. They include those made with another
 * version of the CMS configuration, which the editor warns about before restoring them.
 * @param {string} collectionName Collection name.
 * @returns {EntryDraftBackup[]} Backups.
 */
export const getRestorableBackups = (collectionName) =>
  getAllRestorableBackups().filter((backup) => backup.collectionName === collectionName);

/**
 * Get a draft’s title from its values in the default locale, or another one the draft is written
 * in.
 * @param {InternalEntryCollection} collection Collection.
 * @param {EntryDraftBackup} backup Backup.
 * @returns {string} Title, or an empty string if nothing has been entered yet.
 */
const getTitleFromValues = (collection, { currentValues }) => {
  const { defaultLocale } = collection._i18n;

  return getEntrySummaryFromContent(
    currentValues[defaultLocale] ?? Object.values(currentValues)[0] ?? {},
    { identifierField: getIdentifierFieldName(collection) },
  );
};

/**
 * Turn a backup into a draft to be listed.
 * @param {InternalEntryCollection} collection Collection.
 * @param {EntryDraftBackup} backup Backup.
 * @returns {LocalDraft | undefined} Draft, or `undefined` if there’s no way to open it, as when the
 * entry has been deleted.
 */
const toLocalDraft = (collection, backup) => {
  const { collectionName, slug: key, timestamp, baseEntry, templateId } = backup;
  const base = { key, collectionName, timestamp };
  const { draftId, subPath = '', pullRequestNumber } = parseBackupKey(key);

  if (draftId !== undefined) {
    return {
      ...base,
      title: getTitleFromValues(collection, backup) || _('local_draft.untitled'),
      path: getNewEntryPath(collectionName, { template: templateId }),
      state: { draftId },
    };
  }

  // A backup stored under the slug can have been made from another entry than the one found there
  const entry =
    !baseEntry || baseEntry.subPath === subPath
      ? findRouteEntry({ collectionName, subPath, pullRequestNumber })
      : undefined;

  // The route opens the draft that has renamed the entry at this sub path, where the backup, which
  // is looked up by the draft’s sub path, wouldn’t be restored. Keep it until the rename is gone
  if (entry && entry.subPath !== subPath) {
    return undefined;
  }

  if (entry) {
    return {
      ...base,
      title:
        // An index file goes by its label
        (!isCollectionIndexFile(collection, entry) && getTitleFromValues(collection, backup)) ||
        getEntrySummary(collection, entry),
      path: getEntryEditorPath(collectionName, entry.subPath, { pullRequestNumber }),
      state: { restoreDraft: true },
    };
  }

  if (!baseEntry && subPath === getIndexFileName(collection)) {
    return {
      ...base,
      title: /** @type {string} */ (getIndexFile(collection)?.label),
      path: getNewEntryPath(collectionName),
      state: { index: true, restoreDraft: true },
    };
  }

  return undefined;
};

/**
 * Turn the backup of a file in a file or singleton collection into a draft to be listed.
 * @param {InternalCollection} collection Collection.
 * @param {EntryDraftBackup} backup Backup.
 * @returns {LocalDraft | undefined} Draft, or `undefined` if there’s no way to open it, as when the
 * file has been removed from the configuration, its pull request has been closed, or it’s hidden
 * from the user.
 */
const toLocalFileDraft = (collection, { collectionName, slug: key, timestamp }) => {
  const { subPath: fileName = '', pullRequestNumber } = parseBackupKey(key);
  const file = getCollectionFile(collection, fileName);

  if (
    !file ||
    isHiddenSingleton(collectionName, file) ||
    findRouteUnpublishedEntry({ collectionName, subPath: fileName, pullRequestNumber }).missing
  ) {
    return undefined;
  }

  return {
    key,
    collectionName,
    timestamp,
    title: getCollectionFileLabel(file),
    path: getEntryEditorPath(collectionName, fileName, { pullRequestNumber }),
    state: { restoreDraft: true },
  };
};

/**
 * Get the drafts of all the collections that only exist in this browser, the last edited one first.
 * @returns {LocalDraft[]} Drafts.
 */
export const getAllLocalDrafts = () =>
  getAllRestorableBackups()
    .map((backup) => {
      const collection = getCollection(backup.collectionName);

      if (!collection) {
        return undefined;
      }

      return '_fileMap' in collection
        ? toLocalFileDraft(collection, backup)
        : toLocalDraft(collection, backup);
    })
    .filter((draft) => draft !== undefined);

/**
 * Get the drafts of an entry collection that only exist in this browser, the last edited one first.
 * @param {InternalEntryCollection} collection Collection.
 * @returns {LocalDraft[]} Drafts.
 */
export const getLocalDrafts = (collection) =>
  getRestorableBackups(collection.name)
    .map((backup) => toLocalDraft(collection, backup))
    .filter((draft) => draft !== undefined);

/**
 * Open a draft in the editor, where it can be edited further and saved.
 * @param {LocalDraft} draft Draft.
 */
export const openLocalDraft = ({ path, state }) => {
  goto(path, { state, transitionType: 'forwards' });
};

/**
 * Delete a draft from this browser and tell the user.
 * @param {LocalDraft} draft Draft.
 */
export const discardLocalDraft = async ({ collectionName, key }) => {
  await deleteBackup(collectionName, key);
  backupToastState.current = { saved: false, restored: false, deleted: true };
};
