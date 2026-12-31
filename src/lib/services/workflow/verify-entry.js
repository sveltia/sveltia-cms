import { createRefusal } from '$lib/services/backends/git/shared/publish-refusal';
import {
  checkReviewedHead,
  createChangesRefusal,
  findRefusedPaths,
} from '$lib/services/workflow/merge-checks';
import { findOutdatedRewrites } from '$lib/services/workflow/outdated-rewrites';

/**
 * @import {
 * UnpublishedEntry,
 * WorkflowBackendService,
 * WorkflowMergeState,
 * } from '$lib/types/private';
 * @import { OutdatedRewrites } from '$lib/services/workflow/outdated-rewrites';
 */

/**
 * Result of a check.
 * @typedef {object} VerifiedState
 * @property {WorkflowMergeState} mergeState State of the pull request as just read.
 * @property {OutdatedRewrites} [outdated] How to bring the rewrites of other entries in the pull
 * request up to date, if any are outdated. The merge has to wait for that, unless they’re marked
 * as mergeable.
 */

/**
 * Check that the pull request of the given unpublished entry holds what the CMS has shown for it.
 * The board shows the entry, but a merge or an approval takes the whole pull request as its branch
 * stands, so the pull request is read afresh and checked against what has been shown; whatever
 * follows is then pinned to the commit that was checked. See {@link findRefusedPaths}. A rewrite of
 * another entry that has been published with another change since isn’t refused: see
 * {@link findOutdatedRewrites}.
 * @param {WorkflowBackendService} workflow Workflow service.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Promise<VerifiedState>} State.
 * @throws {Error} A `PUBLISH_REFUSED` error when the check fails.
 */
export const verifyShownEntry = async (workflow, entry) => {
  const mergeState = await workflow.fetchMergeState(entry.workflow.pullRequest);
  const paths = await findRefusedPaths(entry, mergeState, workflow.fetchUnchangedPaths);

  if (!paths.length) {
    return { mergeState };
  }

  const outdated = await findOutdatedRewrites(entry, mergeState, paths);

  if (!outdated) {
    throw await createChangesRefusal(entry, mergeState, paths);
  }

  return { mergeState, outdated };
};

/**
 * Check that the given unpublished entry is the version the user has reviewed, and that its pull
 * request holds nothing else, before acting on the pull request on their behalf without publishing
 * it. See {@link checkReviewedHead} and {@link verifyShownEntry}. Nothing brings the rewrites of
 * other entries up to date then, and the pull request can be merged on the Git service or by
 * Sveltia CMS Additions as it stands, so an outdated one is refused unless a merge is fine with it.
 * @param {WorkflowBackendService} workflow Workflow service.
 * @param {UnpublishedEntry} entry Unpublished entry from the store.
 * @param {string | undefined} reviewedHeadSHA Head commit the user has reviewed, if any.
 * @returns {Promise<void>}
 * @throws {Error} A `PUBLISH_REFUSED` error when either check fails.
 */
export const verifyReviewedEntry = async (workflow, entry, reviewedHeadSHA) => {
  checkReviewedHead(entry, reviewedHeadSHA);

  const { outdated } = await verifyShownEntry(workflow, entry);

  if (outdated && !outdated.mergeable) {
    throw createRefusal({
      reason: 'other_changes',
      paths: outdated.changes.map(({ path }) => path),
    });
  }
};
