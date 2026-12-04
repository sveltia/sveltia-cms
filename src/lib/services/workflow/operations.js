import { createLazyMethods } from '$lib/services/api/lazy-module';
import { unpublishedEntriesLoaded } from '$lib/services/workflow';
import { workflowServices } from '$lib/services/workflow/backend';
import { getReadyWorkflow, startLoadingPullRequests } from '$lib/services/workflow/ready';

/**
 * @import { WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Editorial Workflow operations, which are kept in the `workflow` chunk, keyed by name. Each loads
 * the chunk before calling its counterpart there, with the same arguments.
 */
const operations = createLazyMethods(workflowServices, (module) => module, [
  'saveWorkflowChanges',
  'updateWorkflowStatus',
  'publishWorkflowEntry',
  'publishReviewedEntry',
  'discardWorkflowEntry',
  'discardWorkflowEntries',
  'deleteWorkflowEntries',
  'loadUnpublishedEntries',
  'reloadUnpublishedEntries',
  'checkForWorkflowChanges',
]);

/**
 * Operations on unpublished entries that are called as they are: saving an entry’s changes to its
 * pull request, moving it to another status and publishing it, in `save.js`, and discarding and
 * deleting entries, in `removal.js`.
 */
export const {
  saveWorkflowChanges,
  updateWorkflowStatus,
  publishWorkflowEntry,
  publishReviewedEntry,
  discardWorkflowEntry,
  discardWorkflowEntries,
  deleteWorkflowEntries,
} = operations;

/**
 * Retrieve the unpublished entries from the backend’s open pull requests. See
 * `loadUnpublishedEntries()` in `load.js`. Nothing is fetched when there are no pull requests to
 * load, e.g. when Editorial Workflow is not enabled, so the chunk isn’t either.
 * @param {Promise<WorkflowPullRequest[]> | undefined} [pullRequests] Pull requests being
 * retrieved, from {@link startLoadingPullRequests}. Requested here if omitted.
 * @returns {Promise<void>}
 */
export const loadUnpublishedEntries = async (pullRequests = startLoadingPullRequests()) => {
  if (pullRequests) {
    await operations.loadUnpublishedEntries(pullRequests);
  }
};

/**
 * Reload the unpublished entries. See `reloadUnpublishedEntries()` in `load.js`. Without
 * Editorial Workflow in use, or before the entries are loaded, nothing is reloaded, and the chunk
 * isn’t fetched.
 * @param {{ fresh?: boolean }} [options] Options.
 * @returns {Promise<boolean>} Whether anything has changed.
 */
export const reloadUnpublishedEntries = async (options) =>
  !!getReadyWorkflow() &&
  unpublishedEntriesLoaded.current &&
  operations.reloadUnpublishedEntries(options);

/**
 * Reload the unpublished entries if they may be out of date. See `checkForWorkflowChanges()` in
 * `load.js`. Without Editorial Workflow in use, nothing is checked, and the chunk isn’t fetched,
 * as the polling calls this on every site.
 * @param {{ maxAge?: number }} [options] Options.
 * @returns {Promise<boolean>} Whether anything has changed.
 */
export const checkForWorkflowChanges = async (options) =>
  !!getReadyWorkflow() && operations.checkForWorkflowChanges(options);
