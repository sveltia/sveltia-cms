/*
 * The reviews and comments stored about a pull request, as read by the rules in `trust.js`.
 */

import { reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';
import { readItem } from '$lib/services/workflow/reviews/trust';

/**
 * @import { ReviewActivity, ReviewState, WorkflowPullRequest } from '$lib/types/private';
 * @import { ReadItem } from '$lib/services/workflow/reviews/trust';
 */

/**
 * Order items by date, the ones without a date first, keeping the order of the rest.
 * @template {{ date?: Date }} T
 * @param {T[]} items Items.
 * @returns {T[]} Sorted items.
 */
export const sortByDate = (items) =>
  items.toSorted((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));

/**
 * Get what is stored about a pull request: the activity if it has been read, else the state.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {{ activity?: ReviewActivity, state?: ReviewState }} Data.
 */
export const getStored = ({ number }) =>
  number === undefined
    ? {}
    : {
        activity: reviewActivities.current[number]?.activity,
        state: reviewStates.current[number],
      };

/**
 * Read every review, comment and thread comment stored about a pull request, once each, oldest
 * first. On GitLab, a comment someone has replied to becomes a thread, so the CMS’s records can be
 * in one.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {ReadItem[]} Items.
 */
export const getAllItems = (pullRequest) => {
  const { activity, state } = getStored(pullRequest);

  const items = [
    ...((activity ?? state)?.reviews ?? []),
    ...(activity?.comments ?? []),
    ...(activity?.threads ?? []).flatMap(({ comments }) => comments),
  ];

  const unique = new Map(items.map((item) => [item.id, item]));

  return sortByDate([...unique.values()]).map((item) => readItem(item, pullRequest));
};

/**
 * Get the items that are reviews: those the service lists as such, and the comments that carry a
 * review record, which a service that can’t store a verdict keeps as ordinary comments.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {ReadItem[]} Items, oldest first.
 */
export const getReviewItems = (pullRequest) => {
  const { activity, state } = getStored(pullRequest);
  const ids = new Set((activity ?? state)?.reviews.map(({ id }) => id));

  return getAllItems(pullRequest).filter(
    ({ item, parsed }) => ids.has(item.id) || !!parsed?.review,
  );
};
