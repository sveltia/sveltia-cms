/**
 * @import { WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Regular expression matching the first record of the deletion group a pull request belongs to,
 * for {@link getDeletionGroup}. It’s not global, unlike the one records are removed with, so
 * `match()` gives the captured group ID.
 */
const DELETION_GROUP_RECORD_REGEX = /<!-- sveltia-cms:deletion-group=([\w-]+) -->/;

/**
 * Get the deletion group recorded in the description of the given pull request: the ID of the
 * selection of entries it was opened with to delete. Each entry of a selection gets its own pull
 * request, and the references to the whole selection are removed in every one of them, so they
 * have to be told apart from the pull requests deleting other entries of the same collection one
 * at a time.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {string | undefined} Deletion group ID, or `undefined` for a pull request deleting an
 * entry on its own, or not deleting one at all.
 */
export const getDeletionGroup = ({ description }) =>
  description?.match(DELETION_GROUP_RECORD_REGEX)?.[1];
