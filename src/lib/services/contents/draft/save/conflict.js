import { _ } from '@sveltia/i18n';
import equal from 'fast-deep-equal';

import { tryCheckForRemoteChanges } from '$lib/services/backends/remote-check';
import { allEntries } from '$lib/services/contents';
import { getCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { getOrCreate } from '$lib/services/utils/cache';
import { getCommitAuthorName } from '$lib/services/utils/commit-author';
import { formatDate } from '$lib/services/utils/date';

/**
 * @import { Entry, EntryDraft } from '$lib/types/private';
 */

/**
 * What stands in the way of saving a draft: the entry it was made from is no longer what’s on the
 * branch.
 * @typedef {object} EntryConflict
 * @property {'modified' | 'deleted'} type Whether the entry has been changed or removed by someone
 * else since the draft was opened.
 * @property {Entry} [entry] The entry as it is on the branch now, with the commit author and date
 * when known. Only for a modified entry.
 * @property {boolean} canOverwrite Whether the entry can be saved over the change. An entry stored
 * in a file with the other entries of the collection can’t, as it’s told by its position, and the
 * item at the position may now be another entry that has moved there.
 */

/**
 * Compare the version of an entry that edits were started from with the entry as it is now to tell
 * whether the entry has been changed since. The caller finds the current entry, as where it’s kept
 * depends on the caller: the configured branch, a pull request or an earlier save of a host entry.
 * @param {Entry} originalEntry Version the edits were started from.
 * @param {Entry | undefined} current Entry as it is now, or `undefined` if it has been deleted.
 * @returns {EntryConflict | undefined} The conflict, if any.
 */
export const compareEntries = (originalEntry, current) => {
  const canOverwrite = originalEntry.arrayIndex === undefined;

  if (!current) {
    return { type: 'deleted', canOverwrite };
  }

  // The parsed content is compared rather than the file, so a commit that rewrote the file without
  // changing what it says doesn’t count, nor does one that only touched the entry’s assets. A
  // locale file added or removed does
  if (!equal(current.locales, originalEntry.locales)) {
    return { type: 'modified', entry: current, canOverwrite };
  }

  return undefined;
};

/**
 * Compare the draft’s original entry with the one on the configured branch to tell whether the
 * entry has been changed since the draft was opened.
 * @param {Entry} originalEntry Entry the draft was made from.
 * @returns {EntryConflict | undefined} The conflict, if any.
 */
export const compareWithStore = (originalEntry) =>
  compareEntries(
    originalEntry,
    allEntries.current.find(({ id }) => id === originalEntry.id),
  );

/**
 * Entry given with a conflict in a companion file, keyed by the version of the file it has been
 * made for, so the same object is returned until the file changes again.
 * @type {WeakMap<Entry, Entry>}
 */
const companionConflictEntries = new WeakMap();

/**
 * Find out whether a companion file of the entry has been changed, added or deleted since the draft
 * was opened.
 * @param {EntryDraft} draft Main draft of an existing entry.
 * @param {Entry} [currentEntry] Main entry as it is now, if it’s not the one on the configured
 * branch.
 * @returns {EntryConflict | undefined} The conflict, if any. It’s given in terms of the whole
 * entry: the `entry` is the main entry as it is now, with the author and date of the change.
 */
export const compareCompanionFiles = (draft, currentEntry) => {
  const { originalEntry, collectionName, companionFiles } = draft;

  if (!companionFiles?.length || !originalEntry) {
    return undefined;
  }

  // A deleted main entry has been reported by then
  const main =
    currentEntry ??
    /** @type {Entry} */ (allEntries.current.find(({ id }) => id === originalEntry.id));

  const entries = getCompanionFileEntries(collectionName, main);

  const changed = companionFiles.find(({ name, draft: fileDraft }) => {
    const base = fileDraft.originalEntry;
    const current = entries.find((item) => item.name === name)?.entry;

    return base ? !!compareEntries(base, current) : !!current;
  });

  if (!changed) {
    return undefined;
  }

  const current = entries.find((item) => item.name === changed.name)?.entry;

  const entry = getOrCreate(companionConflictEntries, current ?? main, () => ({
    ...main,
    commitAuthor: current?.commitAuthor,
    commitDate: current?.commitDate,
  }));

  return { type: 'modified', entry, canOverwrite: true };
};

/**
 * Compare every file of the entry the draft was made from with what’s on the configured branch now.
 * @param {EntryDraft} draft Main draft of an existing entry.
 * @returns {EntryConflict | undefined} The conflict, if any. One in the main file comes first.
 */
export const compareDraftWithStore = (draft) =>
  compareWithStore(/** @type {Entry} */ (draft.originalEntry)) ?? compareCompanionFiles(draft);

/**
 * Find out whether saving the draft would overwrite someone else’s change: the repository is
 * checked for commits made since the site data was loaded, and the entry the draft was made from is
 * then compared with the entry as it is now. The check is only about an existing entry on the
 * configured branch; a new entry has nothing to overwrite, and an Editorial Workflow draft with a
 * pull request is compared with the branch it lives on by {@link detectWorkflowConflict} instead,
 * which calls this for one that has none yet.
 *
 * If the repository can’t be reached, the comparison is still made against what’s known, and the
 * commit that follows is left to fail on its own if the backend is really down.
 * @param {EntryDraft} draft Draft about to be saved.
 * @returns {Promise<EntryConflict | undefined>} The conflict, if any.
 */
export const detectEntryConflict = async (draft) => {
  const { isNew, originalEntry } = draft;

  if (isNew || !originalEntry) {
    return undefined;
  }

  await tryCheckForRemoteChanges();

  return compareDraftWithStore(draft);
};

/**
 * Put the conflict into words for the user.
 * @param {EntryConflict} conflict Conflict.
 * @param {string} [locale] Locale to format the date in.
 * @returns {{ description: string, warning: string }} What happened, and what saving would do.
 */
export const describeConflict = ({ type, entry, canOverwrite }, locale) => {
  if (type === 'deleted') {
    return {
      description: _('save_conflict.deleted'),
      warning: _(canOverwrite ? 'save_conflict.recreate_warning' : 'save_conflict.reload_warning'),
    };
  }

  // A modified entry always comes with its current version
  const { commitAuthor, commitDate } = /** @type {Entry} */ (entry);
  const name = getCommitAuthorName(commitAuthor);

  return {
    // Not every backend reports who made a commit along with the file
    description:
      name && commitDate
        ? _('save_conflict.modified_by', {
            values: { name, date: formatDate(commitDate, locale) },
          })
        : _('save_conflict.modified'),
    warning: _(canOverwrite ? 'save_conflict.overwrite_warning' : 'save_conflict.reload_warning'),
  };
};
