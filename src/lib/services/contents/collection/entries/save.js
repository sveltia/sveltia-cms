import { createUpdateToast } from '$lib/services/app/update-toast';
import { isPublishingCommit } from '$lib/services/backends/git/shared/integration';
import { saveChanges } from '$lib/services/backends/save';
import { countEntries } from '$lib/services/contents/collection/companions';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';

/**
 * @import {
 * CommitOptions,
 * Entry,
 * FileChange,
 * InternalEntryCollection,
 * } from '$lib/types/private';
 */

/**
 * Commit changes made to existing entries outside the entry editor, like a bulk edit or a new
 * order, in a single commit, and tell the user how many entries were saved.
 * @param {object} args Arguments.
 * @param {InternalEntryCollection} [args.collection] Entry collection, if they’re all in one.
 * @param {FileChange[]} args.changes File changes to commit.
 * @param {Entry[]} args.savingEntries Entries being saved.
 * @param {CommitOptions} [args.options] Commit options. Default: an update of the collection,
 * whose message takes the field values of the first entry.
 * @returns {Promise<number>} Number of entries saved. `0` if there’s nothing to commit.
 */
export const saveEntryUpdates = async ({
  collection,
  changes,
  savingEntries,
  options = { commitType: 'update', collection, entry: savingEntries[0] },
}) => {
  if (!changes.length) {
    return 0;
  }

  await saveChanges({ changes, savingEntries, options });

  // Companion files are counted as the entry they belong to
  const count = countEntries(savingEntries);

  contentUpdatesToast.current = createUpdateToast({
    saved: true,
    // The changes go straight to the branch, like an entry saved without Editorial Workflow
    published: isPublishingCommit(options),
    count,
  });

  return count;
};
