/**
 * @import { Entry, UnpublishedEntry, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Get the pull request the given version of an entry comes from. Given the original entry of a
 * draft, it tells whether the draft was made from an unpublished version or the published one.
 * @param {Entry | null | undefined} entry Entry, published or not.
 * @returns {WorkflowPullRequest | undefined} Pull request, or `undefined` for a published entry.
 */
export const getEntryPullRequest = (entry) =>
  /** @type {Partial<UnpublishedEntry> | null | undefined} */ (entry)?.workflow?.pullRequest;
