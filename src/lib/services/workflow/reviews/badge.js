/*
 * The wording of what the reviews of a pull request add up to, shown on the cards of the Editorial
 * Workflow page and in the publish dialogs.
 */

import { _, locale as appLocale } from '@sveltia/i18n';

import { getListFormatter } from '$lib/services/contents/i18n';
import { getReviewSummary } from '$lib/services/workflow/reviews/summary';

/**
 * @import { WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * List the names of reviewers in the app locale. A reviewer whose account has been deleted has no
 * name, but their opinion still counts, so they’re listed as an unknown user.
 * @param {string[]} names Names.
 * @returns {string} List.
 */
export const formatReviewerNames = (names) =>
  getListFormatter(/** @type {string} */ (appLocale.current), { style: 'long' }).format(
    names.map((name) => name || _('workflow.review_badge.unknown_reviewer')),
  );

/**
 * Get the warning to show before publishing a pull request that a reviewer has asked to change, or
 * that has only been approved as it was before the latest changes.
 * @param {WorkflowPullRequest | undefined} pullRequest Pull request.
 * @returns {string | undefined} Warning, or `undefined` if there is nothing to warn of.
 */
export const getReviewWarning = (pullRequest) => {
  if (!pullRequest) {
    return undefined;
  }

  const { verdict, changesRequestedBy, approvedBy, updatedSince } = getReviewSummary(pullRequest);

  if (verdict !== 'changes_requested') {
    return verdict && updatedSince
      ? _('workflow.publish_approval_outdated', {
          values: { names: formatReviewerNames(approvedBy) },
        })
      : undefined;
  }

  return _(
    updatedSince
      ? 'workflow.publish_changes_requested_updated'
      : 'workflow.publish_changes_requested',
    { values: { names: formatReviewerNames(changesRequestedBy) } },
  );
};
