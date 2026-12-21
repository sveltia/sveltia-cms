import { getAdditions } from '$lib/services/app/additions';
import { WORKFLOW_STAGES } from '$lib/services/workflow/constants';

/**
 * @import { UnpublishedEntry, WorkflowStatus } from '$lib/types/private';
 */

/**
 * Check whether a change of status takes an entry back to an earlier stage, for more work. An entry
 * can be published, and so scheduled, before it’s marked ready, depending on the `stages` and
 * `direct_publish` options, so any stage counts.
 * @param {WorkflowStatus} prevStatus Status the entry has.
 * @param {WorkflowStatus} status Status it’s moved to.
 * @returns {boolean} Result.
 */
export const isTakenBack = (prevStatus, status) => {
  const stages = /** @type {WorkflowStatus[]} */ (WORKFLOW_STAGES);
  const index = stages.indexOf(status);

  return index >= 0 && index < stages.indexOf(prevStatus);
};

/**
 * Check whether moving an entry to a stage cancels the publish scheduled for it with Sveltia CMS
 * Additions, which the user is asked about first: taking the entry back for more work does.
 * @param {UnpublishedEntry} entry Entry.
 * @param {WorkflowStatus} status Stage it’s moved to.
 * @returns {boolean} Result.
 */
export const isUnscheduledByMove = (entry, status) =>
  isTakenBack(entry.workflow.status, status) &&
  getAdditions()?.getEntrySchedule(entry)?.status === 'pending';
