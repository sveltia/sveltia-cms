import { IndexedDB } from '@sveltia/utils/storage';
import { untrack } from 'svelte';

import { backend } from '$lib/services/backends';
import { getBackupDatabaseName } from '$lib/services/backends/fs/test-constants';
import {
  getKeyWithoutBranch,
  getNewDraftKey,
  isBackupKeyOnCurrentBranch,
} from '$lib/services/contents/draft/backup/keys';
import { createRawState, createRootEffect } from '$lib/services/utils/state.svelte';

/**
 * @import { EntryDraftBackup } from '$lib/types/private';
 */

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
 * Number that goes up whenever a backup is stored or deleted, or another database is opened, so a
 * list of the backups knows when to read them again.
 * @type {{ current: number }}
 */
export const backupRevision = createRawState(0);

/**
 * Check whether backups can be stored, which takes a backend with a database.
 * @returns {boolean} Result.
 */
export const isBackupAvailable = () => !!backupDB;

/**
 * Store a draft backup in IndexedDB, replacing the one under the same key, if any.
 * @param {EntryDraftBackup} backup Backup.
 */
export const putBackup = async (backup) => {
  await backupDB?.put(backup);
  backupRevision.current += 1;
};

/**
 * Delete a draft stored in IndexedDB.
 * @param {string} collectionName Collection name.
 * @param {string} slug Key the draft is stored under. See {@link getBackupSlug}.
 * @returns {Promise<void>} Result.
 */
export const deleteBackup = async (collectionName, slug) => {
  await backupDB?.delete([collectionName, slug]);
  backupRevision.current += 1;
};

/**
 * Get all the draft backups stored in IndexedDB. The backup of a new entry used to be stored under
 * an empty key, so there could only be one for each collection. Such a backup is given a key of its
 * own along the way, or a draft started earlier would be lost. The key is made from the time of the
 * backup, so it’s the same if another tab does this at the same time. A backup that can’t be moved,
 * e.g. because the storage is full, is left out, rather than keeping the others from being listed.
 * @returns {Promise<EntryDraftBackup[]>} Backups.
 */
export const getBackups = async () => {
  /** @type {EntryDraftBackup[]} */
  const backups = (await backupDB?.values()) ?? [];

  const results = await Promise.allSettled(
    backups.map(async (backup) => {
      if (backup.slug) {
        return backup;
      }

      const newBackup = {
        ...backup,
        slug: getNewDraftKey(backup.timestamp.getTime()),
      };

      await backupDB?.put(newBackup);
      await backupDB?.delete([backup.collectionName, '']);

      return newBackup;
    }),
  );

  return results
    .filter((result) => result.status === 'fulfilled')
    .map(({ value }) => value)
    .filter(({ slug }) => isBackupKeyOnCurrentBranch(slug));
};

/**
 * Get a draft backup stored in IndexedDB.
 * @param {string} collectionName Collection name.
 * @param {string} slug Key the draft is stored under. See {@link getBackupSlug}.
 * @returns {Promise<EntryDraftBackup | null>} Backup.
 */
export const getBackup = async (collectionName, slug) => {
  /** @type {EntryDraftBackup | undefined} */
  const backup = await backupDB?.get([collectionName, slug]);

  return backup ?? null;
};

/**
 * Move the backups made on the given branch to the keys used without the `branch` URL parameter,
 * as it’s the default branch, which was taken for another one when chosen in the branch menu. One
 * is left alone if there’s a backup of the same draft already.
 * @param {string} branch Default branch.
 */
export const moveBackupsToDefaultBranch = async (branch) => {
  /** @type {EntryDraftBackup[]} */
  const backups = (await backupDB?.values()) ?? [];

  await Promise.all(
    backups.map(async (backup) => {
      const { collectionName, slug } = backup;
      const newSlug = getKeyWithoutBranch(slug, branch);

      if (newSlug && !(await getBackup(collectionName, newSlug))) {
        await putBackup({ ...backup, slug: newSlug });
        await deleteBackup(collectionName, slug);
      }
    }),
  );
};

createRootEffect(() => {
  // The test backend has no repository, but its drafts are worth backing up all the same, e.g. on
  // the demo site
  const databaseName = getBackupDatabaseName(backend.current);

  if (!databaseName) {
    backupDB = null;
    backupDBName = undefined;
    untrack(() => {
      backupRevision.current += 1;
    });

    return;
  }

  // Reopen the database when the backend or repository has changed, e.g. when the user signs in
  // with the local backend after the GitHub backend was selected
  if (databaseName !== backupDBName) {
    backupDBName = databaseName;
    backupDB = new IndexedDB(databaseName, 'draft-backups', {
      keyPath: ['collectionName', 'slug'], // Composite key
    });
    untrack(() => {
      backupRevision.current += 1;
    });
  }
});
