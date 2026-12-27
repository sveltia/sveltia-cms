/*
 * What each reviewer of a pull request thinks of it, and whether they have seen its latest changes.
 */

import { getUnpublishedEntryByBranch } from '$lib/services/workflow';
import { getReviewSubject } from '$lib/services/workflow/reviews/permissions';
import { getReviewedCommit, hasNativeOpinion } from '$lib/services/workflow/reviews/trust';

/**
 * @import { WorkflowPullRequest } from '$lib/types/private';
 * @import { ReadItem } from '$lib/services/workflow/reviews/trust';
 */

/**
 * Check whether an item is a change request only the service tells of, without a date or commit.
 * @param {ReadItem} read Item.
 * @returns {boolean} Result.
 */
const isNativeChangeRequest = ({ item, parsed, verdict }) =>
  !parsed?.review && !item.date && verdict === 'changes_requested';

/**
 * Check whether an approval that the CMS has recorded isn’t in force. One of a user’s own is only a
 * note of the approval on the Git service, which counts by itself while it stands. One posted
 * through the bot account can’t be withdrawn on the service, so it stands for the commit it was
 * given for, until the pull request leaves the ready stage, if there is one.
 * @param {ReadItem} read Item.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {boolean} Result.
 */
const isRecordedApprovalVoid = (read, pullRequest) => {
  const { item, parsed, verdict } = read;
  const commit = getReviewedCommit(read);
  const review = parsed?.review;

  if (review?.verdict !== 'approved' || hasNativeOpinion(item)) {
    return false;
  }

  if (verdict !== 'approved' || (commit && pullRequest.headSHA && commit !== pullRequest.headSHA)) {
    return true;
  }

  const { stage, stages } = getReviewSubject(
    getUnpublishedEntryByBranch(pullRequest.branch) ?? pullRequest,
  );

  return stage !== 'pending_publish' && stages.includes('pending_publish');
};

/**
 * Get what tells the reviewers apart. The name given by the bot account is no username of the
 * service, so it can’t stand for someone who has one.
 * @param {ReadItem} read Item.
 * @returns {string} Key.
 */
const getKey = ({ item, author }) =>
  author?.via ? `${author.via}\n${author.login}` : (author?.login ?? item.id);

/**
 * Get the opinion each reviewer has now. Their latest verdict counts, a comment never replacing an
 * earlier opinion, and a dismissed or withdrawn review leaving them without one. A review by
 * someone who can’t write to the repository doesn’t count. An approval without a date, which is all
 * GitLab tells, is taken as the latest. So is a change request without a date, unless the reviewer
 * has recorded one through the CMS, which knows the commit.
 * @param {ReadItem[]} items Reviews, oldest first.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {ReadItem[]} Approvals and change requests, one for each reviewer at most.
 */
export const getOpinions = (items, pullRequest) => {
  /** @type {Map<string, ReadItem>} */
  const opinions = new Map();

  const recorded = new Set(
    items
      .filter(
        ({ item, parsed }) =>
          !item.dismissed && !!item.date && parsed?.review?.verdict === 'changes_requested',
      )
      .map(getKey),
  );

  const native = items.filter(isNativeChangeRequest);
  const rest = items.filter((read) => !isNativeChangeRequest(read));

  [...rest, ...native.filter((read) => !recorded.has(getKey(read)))].forEach((read) => {
    const { item, verdict } = read;

    // Not even a dismissed one, which could pass for someone else’s by its username
    if (!item.trusted) {
      return;
    }

    const previous = opinions.get(getKey(read));

    if (previous && previous.verdict === 'approved' && !previous.item.date) {
      return;
    }

    // It had replaced the reviewer’s earlier opinion, which doesn’t come back
    if (item.dismissed || item.nonBinding || isRecordedApprovalVoid(read, pullRequest)) {
      opinions.delete(getKey(read));

      return;
    }

    if (verdict !== 'approved' && verdict !== 'changes_requested') {
      return;
    }

    opinions.set(getKey(read), read);
  });

  return [...opinions.values()];
};

/**
 * Create a function that checks whether the pull request has been updated since a review.
 * @param {ReadItem[]} items All the reviews.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {(read: ReadItem) => boolean} Function. It returns `false` if the commit reviewed isn’t
 * known.
 */
export const createOutdatedCheck = (items, pullRequest) => {
  /**
   * Commits of the approvals the CMS has recorded, for GitLab, which doesn’t tell which one it has.
   * One that someone else has edited is taken for another commit, to be on the safe side.
   * @type {Map<string, string | undefined>}
   */
  const approvedCommits = new Map(
    items
      .filter(
        ({ item, parsed, isEditedApproval }) =>
          item.trusted && (isEditedApproval || parsed?.review?.verdict === 'approved'),
      )
      .map((read) => [
        getKey(read),
        read.isEditedApproval ? 'unknown' : read.parsed?.review?.commit,
      ]),
  );

  return (read) => {
    if (isNativeChangeRequest(read)) {
      return false;
    }

    const commit =
      getReviewedCommit(read) ??
      (read.verdict === 'approved' ? approvedCommits.get(getKey(read)) : undefined);

    return !!commit && !!pullRequest.headSHA && commit !== pullRequest.headSHA;
  };
};
