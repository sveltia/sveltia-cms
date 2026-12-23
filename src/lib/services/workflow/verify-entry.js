import { checkReviewedHead, verifyMergeState } from '$lib/services/workflow/merge-checks';

/**
 * @import {
 * UnpublishedEntry,
 * WorkflowBackendService,
 * WorkflowMergeState,
 * } from '$lib/types/private';
 */

/**
 * Check that the pull request of the given unpublished entry holds what the CMS has shown for it.
 * The board shows the entry, but a merge or an approval takes the whole pull request as its branch
 * stands, so the pull request is read afresh and checked against what has been shown; whatever
 * follows is then pinned to the commit that was checked. See {@link verifyMergeState}.
 * @param {WorkflowBackendService} workflow Workflow service.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Promise<WorkflowMergeState>} State of the pull request as just read.
 * @throws {Error} A `PUBLISH_REFUSED` error when the check fails.
 */
export const verifyShownEntry = async (workflow, entry) => {
  const mergeState = await workflow.fetchMergeState(entry.workflow.pullRequest);

  await verifyMergeState(entry, mergeState, workflow.fetchUnchangedPaths);

  return mergeState;
};

/**
 * Check that the given unpublished entry is the version the user has reviewed, and that its pull
 * request holds nothing else, before acting on the pull request on their behalf. See
 * {@link checkReviewedHead} and {@link verifyShownEntry}.
 * @param {WorkflowBackendService} workflow Workflow service.
 * @param {UnpublishedEntry} entry Unpublished entry from the store.
 * @param {string | undefined} reviewedHeadSHA Head commit the user has reviewed, if any.
 * @returns {Promise<WorkflowMergeState>} State of the pull request as just read.
 * @throws {Error} A `PUBLISH_REFUSED` error when either check fails.
 */
export const verifyReviewedEntry = async (workflow, entry, reviewedHeadSHA) => {
  checkReviewedHead(entry, reviewedHeadSHA);

  return verifyShownEntry(workflow, entry);
};
