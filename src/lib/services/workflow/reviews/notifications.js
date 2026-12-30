/*
 * Notifications about reviews: the changes the signed-in user is asked to review, and their own
 * changes a reviewer has asked them to revise. They’re worked out from the open pull requests, so
 * one goes away by itself once the review is given or the changes are made, and there is nothing to
 * mark as read. This is in the main bundle, as the toolbar shows them.
 */

import { goto } from '$lib/services/app/navigation';
import {
  changeSet,
  isChangeSetsEnabled,
  switchChangeSet,
} from '$lib/services/backends/branch-selection';
import { getUnpublishedEntryEditorPath } from '$lib/services/contents/editor/route';
import { showSidebarPanel } from '$lib/services/contents/editor/sidebar';
import { env } from '$lib/services/user/env.svelte';
import { createDerivedState } from '$lib/services/utils/state.svelte';
import { allUnpublishedEntries, workflowDataReady, workflowEnabled } from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { getBoardEntries } from '$lib/services/workflow/board-entries';
import { getChangeSetId } from '$lib/services/workflow/branch';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';
import {
  getBranchAuthorship,
  loadBranchAuthor,
} from '$lib/services/workflow/reviews/branch-author';
import { isBotSession } from '$lib/services/workflow/reviews/session';
import { getReviewSummary } from '$lib/services/workflow/reviews/summary';
import { boardStages } from '$lib/services/workflow/stages';

/**
 * @import { UnpublishedEntry, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * What is under review. One of `entry`, `files` and `changeSet` is there.
 * @typedef {object} NotificationSubject
 * @property {WorkflowPullRequest} pullRequest Pull request.
 * @property {UnpublishedEntry} [entry] Unpublished entry.
 * @property {boolean} [files] Whether it’s files changed in the Asset Library.
 * @property {boolean} [changeSet] Whether it’s a change set.
 */

/**
 * Notification.
 * @typedef {object} ReviewNotificationProps
 * @property {string} id ID, unique among the notifications.
 * @property {'review_requested' | 'changes_requested'} type What the user is asked for.
 * @property {string[]} names Names of the reviewers asking for changes. An empty name stands for
 * someone whose account has been deleted.
 */

/**
 * Notification with what it’s about.
 * @typedef {NotificationSubject & ReviewNotificationProps} ReviewNotification
 */

/**
 * Whether there can be any notification: a workflow with a review stage, or Open Authoring, is in
 * use.
 */
export const reviewNotificationsEnabled = createDerivedState(
  () => workflowEnabled.current && (openAuthoring.current || boardStages.current.length > 1),
);

/**
 * Everything under review, once per pull request, as one can hold several entries.
 */
const subjects = createDerivedState(() => {
  if (!reviewNotificationsEnabled.current || !workflowDataReady.current) {
    return /** @type {NotificationSubject[]} */ ([]);
  }

  /** @type {NotificationSubject[]} */
  const all = [
    // An entry hidden from the user can’t be opened, nor does it show up on the board
    ...getBoardEntries(allUnpublishedEntries.current).map((entry) => ({
      pullRequest: entry.workflow.pullRequest,
      entry,
    })),
    ...assetRequests.current.map((pullRequest) => ({ pullRequest, files: true })),
    ...(isChangeSetsEnabled()
      ? changeSetRequests.current.map((pullRequest) => ({ pullRequest, changeSet: true }))
      : []),
  ];

  return [
    ...new Map(all.toReversed().map((subject) => [subject.pullRequest.number, subject])).values(),
  ]
    .filter(({ pullRequest }) => pullRequest.number !== undefined)
    .toReversed();
});

/**
 * What has an open change request that hasn’t been answered with a new version, whoever the author
 * is.
 */
const revisable = createDerivedState(() =>
  subjects.current.flatMap((subject) => {
    const { verdict, updatedSince, changesRequestedBy } = getReviewSummary(subject.pullRequest);

    return verdict === 'changes_requested' && !updatedSince
      ? [{ subject, names: changesRequestedBy }]
      : [];
  }),
);

/**
 * Check whether what is under review is the signed-in user’s own work. With the bot account of
 * Sveltia CMS Additions, that’s told by the commits, which {@link loadNotificationAuthors} reads.
 * @param {NotificationSubject} subject What is under review.
 * @returns {boolean} Result. `false` if it isn’t known (yet).
 */
const isOwn = ({ pullRequest, entry }) =>
  isBotSession()
    ? getBranchAuthorship(entry ?? pullRequest) === true
    : isPullRequestAuthor(pullRequest);

/**
 * Notifications for the signed-in user, the requested changes to their own work first.
 */
export const reviewNotifications = createDerivedState(() => [
  ...revisable.current
    .filter(({ subject }) => isOwn(subject))
    .map(
      ({ subject, names }) =>
        /** @type {ReviewNotification} */ ({
          ...subject,
          id: `changes_requested-${subject.pullRequest.number}`,
          type: 'changes_requested',
          names,
        }),
    ),
  ...subjects.current
    .filter(({ pullRequest }) => getReviewSummary(pullRequest).reviewRequested)
    .map(
      (subject) =>
        /** @type {ReviewNotification} */ ({
          ...subject,
          id: `review_requested-${subject.pullRequest.number}`,
          type: 'review_requested',
          names: [],
        }),
    ),
]);

/**
 * Find out who the author of the work with requested changes is, if the user posts through the bot
 * account. Only that work is looked at, as it takes requests. Reactive to what has to be read.
 */
export const loadNotificationAuthors = () => {
  if (isBotSession()) {
    revisable.current.forEach(({ subject: { pullRequest, entry } }) => {
      loadBranchAuthor(entry ?? pullRequest);
    });
  }
};

/**
 * Open what a notification is about: the entry with its Review panel, the change set, or the
 * Editorial Workflow page for files and for an entry about to be deleted, which has no editor.
 * @param {ReviewNotification} notification Notification.
 */
export const openReviewNotification = ({ pullRequest, entry, changeSet: isSet }) => {
  if (entry && entry.workflow.status !== 'pending_deletion') {
    // The sheet would cover the whole editor on a small screen
    if (!env.isSmallScreen) {
      showSidebarPanel('review');
    }

    goto(getUnpublishedEntryEditorPath(entry));

    return;
  }

  if (isSet && pullRequest.branch !== changeSet.current?.branch) {
    switchChangeSet(/** @type {string} */ (getChangeSetId(pullRequest.branch)));

    return;
  }

  goto('/workflow');
};
