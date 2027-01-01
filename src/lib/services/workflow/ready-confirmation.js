/*
 * Marking an entry ready approves its pull request, so what rides along has to be shown first.
 */

import { getAttachedFiles } from '$lib/services/workflow/attached-files';
import { getUndescribedChanges } from '$lib/services/workflow/undescribed-values';

/**
 * @import { UnpublishedEntry, WorkflowStatus } from '$lib/types/private';
 */

/**
 * Check whether files or entries are published along with an entry.
 * @param {UnpublishedEntry} entry Entry.
 * @returns {boolean} Result.
 */
export const hasAttachments = (entry) =>
  !!entry.workflow.companions?.length || !!getAttachedFiles(entry).length;

/**
 * Check whether the user is to be asked before moving an entry to a stage, with what’s published
 * listed: when it’s marked ready, which approves its pull request, and there are files or entries
 * published along with it, or changes to values no field describes, or those couldn’t be checked.
 * @param {UnpublishedEntry} entry Entry as the user has seen it.
 * @param {WorkflowStatus} status Stage it’s moved to.
 * @returns {boolean} Result.
 */
export const needsReadyConfirmation = (entry, status) => {
  if (status !== 'pending_publish') {
    return false;
  }

  if (hasAttachments(entry)) {
    return true;
  }

  const { changes, failed } = getUndescribedChanges(entry);

  return failed || !!changes.length;
};
