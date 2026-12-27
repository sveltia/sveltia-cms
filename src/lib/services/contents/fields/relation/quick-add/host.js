import { unique } from '@sveltia/utils/array';

import { allEntries } from '$lib/services/contents';
import { getHostDraft } from '$lib/services/contents/draft/host-draft';
import { compareEntries } from '$lib/services/contents/draft/save/conflict';
import {
  getUnpublishedEntryByBranch,
  getUnpublishedEntryByDraft,
  isWorkflowDraft,
  isWorkflowEnabled,
} from '$lib/services/workflow';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * InternalEntryCollection,
 * PendingEntry,
 * QuickAddHost,
 * UnlistedEntry,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 * @import { EntryConflict } from '$lib/services/contents/draft/save/conflict';
 */

/**
 * Get the entry the pending entries of the given draft are saved along with: the entry being
 * edited, or, in a quick-add dialog, the one the dialog was opened from, however deeply nested.
 * @param {EntryDraft} draft Draft.
 * @returns {QuickAddHost} Host entry.
 */
export const getQuickAddHost = (draft) => {
  if (draft.quickAddHost) {
    return draft.quickAddHost;
  }

  // The draft of a companion file is saved along with the main one
  const host = getHostDraft(draft);

  return {
    collectionName: host.collectionName,
    workflow: isWorkflowDraft(host),
    branch: getUnpublishedEntryByDraft(host)?.workflow.pullRequest.branch,
    entryIds: [host.id],
  };
};

/**
 * Get the host to give the draft of a quick-add dialog opened from the given draft: the same host,
 * along with the given draft’s own entry, so none of the entries being edited in the dialogs opened
 * so far can be edited again from a nested dialog, where its changes would be overwritten.
 * @param {EntryDraft} parentDraft Draft the dialog is opened from.
 * @returns {QuickAddHost} Host entry.
 */
export const getNestedQuickAddHost = (parentDraft) => {
  const host = getQuickAddHost(parentDraft);

  return { ...host, entryIds: unique([...host.entryIds, parentDraft.id]) };
};

/**
 * Get the unpublished entry the host entry of the given draft has been saved as, whose pull request
 * holds the entries created or edited from it earlier.
 * @param {EntryDraft} draft Draft.
 * @returns {UnpublishedEntry | undefined} Unpublished entry, or `undefined` if the host entry has
 * no pull request.
 */
export const getHostUnpublishedEntry = (draft) => {
  const { branch } = getQuickAddHost(draft);

  return branch ? getUnpublishedEntryByBranch(branch) : undefined;
};

/**
 * Get the entries a Relation field value of the given draft can refer to before they’re among the
 * entries of their collection: those an earlier save of the host entry has created or changed in
 * its pull request, and the entries pending on the draft, which come last, so they take the place
 * of an earlier version. A label resolved through a Relation field of a referenced entry finds them
 * there, as they aren’t in the collection until they’re saved, or the pull request is published.
 * @param {EntryDraft | null | undefined} draft Draft being edited.
 * @param {PendingEntry[]} [pendingEntries] Pending entries to include. Default: those of the draft.
 * @returns {UnlistedEntry[] | undefined} Entries, or `undefined` without a draft.
 */
export const getUnlistedEntries = (draft, pendingEntries = undefined) => {
  if (!draft) {
    return undefined;
  }

  const entries = pendingEntries ?? draft.pendingEntries;
  const companions = getHostUnpublishedEntry(draft)?.workflow.companions ?? [];

  return companions.length ? [...companions, ...entries] : entries;
};

/**
 * Get the given existing entry as it is now for the host entry of the given draft: as an earlier
 * save of the host entry has created or changed it in its pull request, or as it is on the
 * configured branch.
 * @param {EntryDraft} draft Draft.
 * @param {string} id Entry ID.
 * @returns {Entry | undefined} Entry, or `undefined` if it has been deleted.
 */
export const getLatestEntry = (draft, id) => {
  const hostEntry = getHostUnpublishedEntry(draft);

  return (
    (hostEntry?.workflow.companions ?? []).find(({ entry }) => entry.id === id)?.entry ??
    allEntries.current.find((entry) => entry.id === id)
  );
};

/**
 * Compare the given version of an existing entry edited from a Relation field with the entry as it
 * is now for the host entry of the given draft, to tell whether someone else has changed it since.
 * See {@link getLatestEntry}.
 * @param {EntryDraft} draft Draft.
 * @param {Entry} baseEntry Version of the entry the edits were made to.
 * @returns {EntryConflict | undefined} The conflict, if any.
 */
export const compareWithLatest = (draft, baseEntry) =>
  compareEntries(baseEntry, getLatestEntry(draft, baseEntry.id));

/**
 * Check whether an entry of the given collection can be saved along with the host entry. While the
 * host entry is saved through Editorial Workflow, the entry goes into its pull request, where it’s
 * reviewed and published along with it, unless it’s in the same collection: the pull request
 * stands for the host entry, whose card lists the other entries, so one of the same collection
 * couldn’t be told apart from it. Otherwise, the entry is committed along with the host entry, so
 * it can’t be in a collection under the workflow, which would skip the review the collection asks
 * for. The same goes for publishing the host entry without its review: see `canSkipReviewAlong()`
 * in the workflow service.
 * @param {QuickAddHost} host Host entry.
 * @param {InternalEntryCollection} collection Collection of the entry.
 * @returns {boolean} Result.
 */
export const canSaveAlongHost = (host, collection) =>
  host.workflow ? collection.name !== host.collectionName : !isWorkflowEnabled(collection);
