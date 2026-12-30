import { getAdditions } from '$lib/services/app/additions';
import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import { isEntryAlreadyPublished, openAuthoring } from '$lib/services/workflow/open-authoring';
import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';
import { refreshReview } from '$lib/services/workflow/reviews/load';
import { isBotSession } from '$lib/services/workflow/reviews/session';
import { reviewNotice } from '$lib/services/workflow/reviews/state';
import { isTakenBack } from '$lib/services/workflow/schedule';
import { getWorkflowService } from '$lib/services/workflow/service';
import {
  settlePublishedEntry,
  upsertUnpublishedEntry,
} from '$lib/services/workflow/unpublished-store';
import { verifyReviewedEntry } from '$lib/services/workflow/verify-entry';

/**
 * @import {
 * UnpublishedEntry,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Check whether the signed-in user’s approval of the given pull request is recorded on the Git
 * service. See {@link recordApproval}.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {boolean} Result.
 */
const isApprovalRecorded = (pullRequest) =>
  pullRequest.number !== undefined &&
  !openAuthoring.current &&
  !pullRequest.fork &&
  !isPullRequestAuthor(pullRequest);

/**
 * Verify the given pull request before it’s moved to the ready stage, if the move approves it, so
 * one that is refused isn’t left there without an approval. When the check can’t be made, e.g. the
 * Git service couldn’t be reached, the move goes ahead, and it’s the approval that fails.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {() => Promise<void>} verify Function that checks the pull request can be approved.
 * @returns {Promise<() => Promise<void>>} Function giving the result of the check, to be passed to
 * {@link recordApproval} once the pull request has been moved.
 * @throws {Error} A `PUBLISH_REFUSED` error when the verification refuses the pull request.
 */
export const verifyBeforeApproval = async (pullRequest, verify) => {
  /** @type {any} */
  let error;

  if (isApprovalRecorded(pullRequest)) {
    try {
      await verify();
    } catch (/** @type {any} */ ex) {
      if (ex?.message === PUBLISH_REFUSED) {
        throw ex;
      }

      error = ex;
    }
  }

  return async () => {
    if (error) {
      throw error;
    }
  };
};

/**
 * Make a change to the signed-in user’s review of a pull request, then bring what is shown of the
 * reviews up to date. A failure is logged rather than thrown, as the status change doesn’t depend
 * on the review, except a refused verification.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {object} args Arguments.
 * @param {() => Promise<void>} args.change Function that makes the change.
 * @param {string} args.action What is being done, for the log.
 * @param {boolean | undefined} args.skipReviewReload See {@link recordApproval}.
 * @returns {Promise<boolean>} Whether the change was made.
 * @throws {Error} A `PUBLISH_REFUSED` error when the verification refuses the pull request.
 */
const changeReview = async (pullRequest, { change, action, skipReviewReload }) => {
  try {
    await change();

    // Shown on the card and in the editor. Not awaited, as the status change doesn’t depend on it
    if (!skipReviewReload) {
      refreshReview(pullRequest);
    }

    return true;
  } catch (/** @type {any} */ ex) {
    if (ex?.message === PUBLISH_REFUSED) {
      throw ex;
    }

    // eslint-disable-next-line no-console
    console.warn(`Failed to ${action} the pull request.`, ex);

    return false;
  }
};

/**
 * Approve the given pull request on behalf of the signed-in user. Moving an entry to the ready
 * stage is the CMS’s way of approving it, so the approval is recorded on the Git service too, where
 * a branch protection rule may require one before the pull request can be merged. The Git services
 * don’t let anyone approve their own pull request, and an Open Authoring contributor’s approval
 * doesn’t count, so neither is attempted. Nor is a pull request a contributor opened from their
 * fork approved: the CMS has only shown the entry, not whatever else their branch holds, so the
 * approval is left to the review on the Git service.
 *
 * Likewise, anyone who can push to the branch can add changes the CMS doesn’t show, so the pull
 * request is verified before it’s approved, the way it is before it’s published. The review is a
 * bonus on top of the status change, which has already been made, so a failure doesn’t undo it: the
 * user may not be allowed to review. A failed approval is shown as a warning, apart from through
 * the bot account of Sveltia CMS Additions, which the Git service doesn’t let approve its own pull
 * request. A refused verification is thrown instead, for the user to be told why the pull request
 * isn’t approved.
 *
 * The text of a review, if any, is never lost: if the pull request isn’t approved, it’s submitted
 * as a comment.
 * @param {WorkflowPullRequest} pullRequest Pull request, whose head commit is the one approved.
 * @param {object} options Options.
 * @param {() => Promise<void>} options.verify Function that checks the pull request can be approved
 * at its head commit. Not called when no approval is attempted.
 * @param {string} [options.body] Text of the review.
 * @param {boolean} [options.skipReviewReload] Whether not to read the reviews again afterwards, as
 * the caller does so itself, or the pull request is about to be merged.
 * @returns {Promise<void>}
 * @throws {Error} A `PUBLISH_REFUSED` error when the verification refuses the pull request, or an
 * error when neither the approval nor its text could be submitted.
 */
export const recordApproval = async (pullRequest, { verify, body, skipReviewReload = false }) => {
  if (pullRequest.number === undefined) {
    return;
  }

  const workflow = getWorkflowService();

  /**
   * Submit the text of an approval that isn’t made as a comment.
   * @returns {Promise<void>}
   */
  const keepText = async () => {
    if (body) {
      await workflow.submitReview(pullRequest, { verdict: 'commented', body });
    }
  };

  if (!isApprovalRecorded(pullRequest)) {
    await keepText();

    return;
  }

  const approved = await changeReview(pullRequest, {
    action: 'approve',
    skipReviewReload,
    /**
     * Verify the pull request, then approve it.
     */
    change: async () => {
      await verify();
      await (body ? workflow.approve(pullRequest, body) : workflow.approve(pullRequest));
    },
  });

  if (!approved) {
    if (!isBotSession()) {
      reviewNotice.current = { key: 'workflow.review.approval_failed' };
    }

    await keepText();
  }
};

/**
 * Withdraw the signed-in user’s approval of the given pull request, as it’s moved back from the
 * ready stage, so it can’t be merged on the Git service on the strength of it. Nothing is done
 * where no approval is recorded: see {@link recordApproval}. A failure, e.g. because the user may
 * not dismiss a review on GitHub, is only logged.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {object} [options] Options.
 * @param {boolean} [options.skipReviewReload] See {@link recordApproval}.
 * @returns {Promise<void>}
 * @throws {Error} A `PUBLISH_REFUSED` error if the Git service layer throws one.
 */
export const withdrawRecordedApproval = async (pullRequest, { skipReviewReload = false } = {}) => {
  if (!isApprovalRecorded(pullRequest)) {
    return;
  }

  const workflow = getWorkflowService();

  await changeReview(pullRequest, {
    action: 'withdraw the approval of',
    skipReviewReload,
    /**
     * Withdraw the approval.
     * @returns {Promise<void>} Nothing.
     */
    change: () => workflow.withdrawApproval(pullRequest),
  });
};

/**
 * Approve the pull request of an entry without moving it, once it has been verified to hold what
 * the user has reviewed: a second approval of an entry already in the ready stage, or one of a
 * collection without that stage.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {object} args Arguments.
 * @param {string | undefined} args.reviewedHeadSHA Head commit the user has reviewed.
 * @param {string} [args.reviewBody] Text of the review.
 * @param {boolean} [args.skipReviewReload] See {@link recordApproval}.
 * @returns {Promise<void>}
 * @throws {Error} See {@link recordApproval}.
 */
export const approveEntry = async (entry, { reviewedHeadSHA, reviewBody, skipReviewReload }) => {
  const workflow = getWorkflowService();
  const { pullRequest } = entry.workflow;

  await recordApproval(pullRequest, {
    /**
     * Check that the pull request holds what the user has reviewed.
     */
    verify: async () => {
      await verifyReviewedEntry(workflow, entry, reviewedHeadSHA);
    },
    body: reviewBody,
    skipReviewReload,
  });
};

/**
 * Cancel the publish scheduled for an entry that has just been taken back for more work, if any.
 * Its commit stays the same, so Sveltia CMS Additions would still publish it. If the schedule can’t
 * be canceled, the entry goes back to the stage it was in, so the two still agree.
 * @param {UnpublishedEntry} entry Entry as it was.
 * @param {WorkflowPullRequest} pullRequest Its pull request, with the new status.
 * @returns {Promise<void>}
 * @throws {Error} When the schedule can’t be canceled.
 */
const cancelScheduleOfMovedEntry = async (entry, pullRequest) => {
  try {
    await getAdditions()?.cancelEntrySchedule(entry, { required: true });
  } catch (/** @type {any} */ ex) {
    try {
      const restored = await getWorkflowService().updateStatus(pullRequest, entry.workflow.status);

      upsertUnpublishedEntry({ ...entry, workflow: { ...entry.workflow, pullRequest: restored } });
    } catch (/** @type {any} */ restoreError) {
      // Left in the new stage, with its schedule still shown
      // eslint-disable-next-line no-console
      console.error(restoreError);
    }

    throw ex;
  }
};

/**
 * Change the Editorial Workflow status of the given unpublished entry, which updates the label and
 * the draft state on the corresponding pull request. Moving the entry from the drafting or review
 * stage to the ready stage also approves the pull request, and moving it back withdraws the
 * approval; see {@link recordApproval} and {@link withdrawRecordedApproval}.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {WorkflowStatus} status New status.
 * @param {object} [options] Options.
 * @param {string} [options.reviewedHeadSHA] Head commit the user has reviewed, if it may be older
 * than that of the given entry, which is the one taken when the option is left out. An option given
 * as `undefined` means the user hasn’t seen any version of the pull request, so it isn’t approved.
 * @param {string} [options.reviewBody] Text of a review approving the entry. Submitted with the
 * approval, or as a comment when there is no approval.
 * @param {boolean} [options.skipReviewReload] See {@link recordApproval}.
 * @returns {Promise<UnpublishedEntry>} Updated entry.
 * @throws {Error} When the status can’t be changed, including, with a `PUBLISH_REFUSED` message,
 * when the pull request can’t be approved as the user has reviewed it.
 */
export const updateWorkflowStatus = async (entry, status, options = {}) => {
  const workflow = getWorkflowService();
  const { pullRequest, status: prevStatus } = entry.workflow;

  // Not a default value, which an `undefined` head would fall back to as well
  const reviewedHeadSHA =
    'reviewedHeadSHA' in options ? options.reviewedHeadSHA : pullRequest.headSHA;

  const editable = ['draft', 'pending_review'];
  const approving = status === 'pending_publish' && editable.includes(prevStatus);
  /** @type {(() => Promise<void>) | undefined} */
  let verified;

  // Update the store before the request so the UI reflects the new status right away, rather than
  // after the round trip to the backend. The change is rolled back if the request fails.
  upsertUnpublishedEntry({
    ...entry,
    workflow: { ...entry.workflow, status, pullRequest: { ...pullRequest, status } },
  });

  /** @type {WorkflowPullRequest} */
  let newPullRequest;

  try {
    if (approving) {
      verified = await verifyBeforeApproval(pullRequest, async () => {
        await verifyReviewedEntry(workflow, entry, reviewedHeadSHA);
      });
    }

    newPullRequest = await workflow.updateStatus(pullRequest, status);
  } catch (/** @type {any} */ ex) {
    // A maintainer has merged the entry’s pull request since the board was loaded, and the branch
    // held nothing more, so the entry is published: it leaves the board for the entry list, the
    // way it does once published from the CMS. Anything else puts the entry back as it was
    if (isEntryAlreadyPublished(ex)) {
      settlePublishedEntry(entry);
    } else {
      upsertUnpublishedEntry(entry);
    }

    throw ex;
  }

  const updatedEntry = {
    ...entry,
    workflow: { ...entry.workflow, pullRequest: newPullRequest, status },
  };

  upsertUnpublishedEntry(updatedEntry);

  // Only once the entry has moved, so one that couldn’t be keeps its schedule
  if (isTakenBack(prevStatus, status)) {
    await cancelScheduleOfMovedEntry(entry, newPullRequest);
  }

  // The approval is awaited, so a publish right after doesn’t race it to the merge
  if (verified) {
    // Pinned to the commit verified, not whatever the backend reports now
    const { headSHA } = entry.workflow.pullRequest;

    await recordApproval(
      { ...newPullRequest, headSHA },
      {
        verify: verified,
        body: options.reviewBody,
        skipReviewReload: options.skipReviewReload,
      },
    );
  } else {
    if (prevStatus === 'pending_publish' && editable.includes(status)) {
      await withdrawRecordedApproval(newPullRequest, {
        skipReviewReload: options.skipReviewReload,
      });
    }

    if (options.reviewBody) {
      await workflow.submitReview(newPullRequest, {
        verdict: 'commented',
        body: options.reviewBody,
      });
    }
  }

  return updatedEntry;
};
