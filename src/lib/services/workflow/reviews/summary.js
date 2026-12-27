/*
 * What the reviews of a pull request add up to. This only depends on what is stored, so the board
 * in the main bundle can call it.
 */

import { _ } from '@sveltia/i18n';

import { user } from '$lib/services/user/account.svelte';
import { getReviewItems, getStored } from '$lib/services/workflow/reviews/items';
import { createOutdatedCheck, getOpinions } from '$lib/services/workflow/reviews/opinions';
import { isBotSession } from '$lib/services/workflow/reviews/session';
import { getReviewedCommit } from '$lib/services/workflow/reviews/trust';

/**
 * @import { ReviewUser, WorkflowPullRequest } from '$lib/types/private';
 * @import { ReadItem } from '$lib/services/workflow/reviews/trust';
 */

/**
 * Summary of the reviews of a pull request.
 * @typedef {object} ReviewSummary
 * @property {'approved' | 'changes_requested'} [verdict] Overall verdict.
 * @property {string[]} changesRequestedBy Names of the reviewers asking for changes.
 * @property {string[]} approvedBy Names of the reviewers approving: those who have seen the current
 * commit, or else those who approved an earlier one.
 * @property {boolean} updatedSince Whether the pull request has been updated since a change
 * request, or since every approval if there is none.
 * @property {boolean} reviewRequested Whether the signed-in user is asked for a review.
 */

/**
 * Get the users asked for a review who still have to give it. GitLab can go on listing someone who
 * has reviewed through a comment of the CMS. As when they were asked isn’t known, that’s only taken
 * to have answered the request if the review is of the current commit.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {ReviewUser[]} Users.
 */
export const getRequestedReviewers = (pullRequest) => {
  const { activity, state } = getStored(pullRequest);

  const reviewed = new Set(
    getReviewItems(pullRequest).flatMap(({ item, parsed, author }) =>
      parsed?.review &&
      !author?.via &&
      !item.dismissed &&
      !!pullRequest.headSHA &&
      getReviewedCommit({ item, parsed }) === pullRequest.headSHA &&
      item.author
        ? [item.author.login.toLowerCase()]
        : [],
    ),
  );

  return ((activity ?? state)?.requestedReviewers ?? []).filter(
    ({ login }) => !reviewed.has(login.toLowerCase()),
  );
};

/**
 * Sum up the verdicts given on a pull request. See {@link getOpinions} for what counts.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {ReviewSummary} Summary.
 */
export const getReviewSummary = (pullRequest) => {
  const items = getReviewItems(pullRequest);
  const opinions = getOpinions(items, pullRequest);
  const isOutdated = createOutdatedCheck(items, pullRequest);
  const allApprovals = opinions.filter(({ verdict }) => verdict === 'approved');
  const currentApprovals = allApprovals.filter((read) => !isOutdated(read));
  const approvals = currentApprovals.length ? currentApprovals : allApprovals;
  const requests = opinions.filter(({ verdict }) => verdict === 'changes_requested');

  /**
   * Get the name shown for the reviewer.
   * @param {ReadItem} read Item.
   * @returns {string} Name.
   */
  const getName = ({ author }) =>
    author?.via
      ? _('workflow.review.author_via', { values: { name: author.name, login: author.via } })
      : (author?.name ?? '');

  const login = user.account?.login?.toLowerCase();
  let verdict;

  if (requests.length) {
    verdict = /** @type {const} */ ('changes_requested');
  } else if (approvals.length) {
    verdict = /** @type {const} */ ('approved');
  }

  return {
    ...(verdict ? { verdict } : {}),
    changesRequestedBy: requests.map(getName),
    approvedBy: approvals.map(getName),
    updatedSince: (requests.length ? requests : approvals).some(isOutdated),
    // Someone posting through the bot account isn’t a user of the Git service, where their username
    // can be someone else’s
    reviewRequested:
      !!login &&
      !isBotSession() &&
      getRequestedReviewers(pullRequest).some((r) => r.login.toLowerCase() === login),
  };
};
