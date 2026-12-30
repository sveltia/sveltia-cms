import { createLazyMethods } from '$lib/services/api/lazy-module';
import { createStaleCheck } from '$lib/services/backends/git/shared/head';
import { finishLoadingUnpublishedEntries, unpublishedEntriesLoaded } from '$lib/services/workflow';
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
  'buildRenameChanges',
  'saveWorkflowChanges',
  'updateWorkflowStatus',
  'publishWorkflowEntry',
  'publishReviewedEntry',
  'prepareScheduledPublish',
  'discardWorkflowEntry',
  'discardWorkflowEntries',
  'deleteWorkflowEntries',
  'saveAssetRequest',
  'publishAssetRequest',
  'discardAssetRequest',
  'loadUnpublishedEntries',
  'reloadUnpublishedEntries',
  'checkForWorkflowChanges',
  'syncChangeSetRequest',
  'loadReviewActivity',
  'submitEntryReview',
  'submitRequestReview',
  'addReviewComment',
  'replyToComment',
  'resolveComment',
  'replyToThread',
  'resolveThread',
  'fetchReviewerCandidates',
  'setReviewerRequest',
]);

/**
 * Operations on unpublished entries that are called as they are: working out the changes of an
 * entry renamed again, in `rename-changes.js`, saving an entry’s changes to its pull request, in
 * `save.js`, moving it to another status, in `status.js`, publishing it, in `publish.js`, getting
 * it ready to be published later, in `prepare-schedule.js`, discarding and deleting entries, in
 * `removal.js`, and saving, publishing and discarding the assets uploaded from the Asset Library,
 * in `asset-requests.js`, and keeping the pull request of a change set, in `change-sets.js`.
 * Reviews are read in `reviews/load.js` and submitted in `reviews/submit.js`.
 */
export const {
  buildRenameChanges,
  saveWorkflowChanges,
  updateWorkflowStatus,
  publishWorkflowEntry,
  publishReviewedEntry,
  prepareScheduledPublish,
  discardWorkflowEntry,
  discardWorkflowEntries,
  deleteWorkflowEntries,
  saveAssetRequest,
  publishAssetRequest,
  discardAssetRequest,
  syncChangeSetRequest,
  loadReviewActivity,
  submitEntryReview,
  submitRequestReview,
  addReviewComment,
  replyToComment,
  resolveComment,
  replyToThread,
  resolveThread,
  fetchReviewerCandidates,
  setReviewerRequest,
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
  if (!pullRequests) {
    return;
  }

  const isStale = createStaleCheck();

  // The chunk awaits the pull requests and handles their failure, but it may never get them if it
  // fails to load, which would leave a rejection unhandled
  pullRequests.catch(() => undefined);

  try {
    await operations.loadUnpublishedEntries(pullRequests);
  } catch (/** @type {any} */ ex) {
    // The chunk has failed to load, as the function there handles its own errors. Mark the entries
    // as loaded anyway, as it does
    // eslint-disable-next-line no-console
    console.error(ex);

    if (!isStale()) {
      finishLoadingUnpublishedEntries();
    }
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
