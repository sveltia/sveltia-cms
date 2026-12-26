import { getAdditions } from '$lib/services/app/additions';
import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import { isEntryAlreadyPublished, openAuthoring } from '$lib/services/workflow/open-authoring';
import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';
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
 * Approve the given pull request on behalf of the signed-in user, or withdraw their approval.
 * Moving an entry to the ready stage is the CMS’s way of approving it, so the approval is recorded
 * on the Git service too, where a branch protection rule may require one before the pull request
 * can be merged; moving it back withdraws the approval, so it can’t be merged there on the strength
 * of it. The Git services don’t let anyone approve their own pull request, and an Open Authoring
 * contributor’s approval doesn’t count, so neither is attempted. Nor is a pull request a
 * contributor opened from their fork approved: the CMS has only shown the entry, not whatever else
 * their branch holds, so the approval is left to the review on the Git service.
 *
 * Likewise, anyone who can push to the branch can add changes the CMS doesn’t show, so the pull
 * request is verified before it’s approved, the way it is before it’s published. The review is a
 * bonus on top of the status change, which has already been made, so a failure is only logged: the
 * user may not be allowed to review, or to dismiss a review on GitHub. A refused verification is
 * thrown instead, for the user to be told why the pull request isn’t approved.
 * @param {WorkflowPullRequest} pullRequest Pull request, whose head commit is the one approved.
 * @param {boolean} approved Whether to approve the pull request rather than withdraw the approval.
 * @param {() => Promise<void>} [verify] Function that checks the pull request can be approved at
 * its head commit, required to approve it. Not called when no approval is attempted.
 * @returns {Promise<void>}
 * @throws {Error} A `PUBLISH_REFUSED` error when the verification refuses the pull request.
 */
export const reviewPullRequest = async (pullRequest, approved, verify) => {
  const { number } = pullRequest;

  if (
    openAuthoring.current ||
    pullRequest.fork ||
    number === undefined ||
    isPullRequestAuthor(pullRequest)
  ) {
    return;
  }

  const workflow = getWorkflowService();

  try {
    if (approved) {
      await /** @type {() => Promise<void>} */ (verify)();
      await workflow.approve(pullRequest);
    } else {
      await workflow.withdrawApproval(pullRequest);
    }
  } catch (/** @type {any} */ ex) {
    if (ex?.message === PUBLISH_REFUSED) {
      throw ex;
    }

    // eslint-disable-next-line no-console
    console.warn(
      `Failed to ${approved ? 'approve' : 'withdraw the approval of'} the pull request.`,
      ex,
    );
  }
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
 * approval; see {@link reviewPullRequest}.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {WorkflowStatus} status New status.
 * @param {object} [options] Options.
 * @param {string} [options.reviewedHeadSHA] Head commit the user has reviewed, if it may be older
 * than that of the given entry, which is the one taken when the option is left out. An option given
 * as `undefined` means the user hasn’t seen any version of the pull request, so it isn’t approved.
 * @returns {Promise<UnpublishedEntry>} Updated entry.
 * @throws {Error} When the status can’t be changed, or, with a `PUBLISH_REFUSED` message, when the
 * entry has moved to the ready stage but its pull request isn’t approved.
 */
export const updateWorkflowStatus = async (entry, status, options = {}) => {
  const workflow = getWorkflowService();
  const { pullRequest, status: prevStatus } = entry.workflow;

  // Not a default value, which an `undefined` head would fall back to as well
  const reviewedHeadSHA =
    'reviewedHeadSHA' in options ? options.reviewedHeadSHA : pullRequest.headSHA;

  const editable = ['draft', 'pending_review'];

  // Update the store before the request so the UI reflects the new status right away, rather than
  // after the round trip to the backend. The change is rolled back if the request fails.
  upsertUnpublishedEntry({
    ...entry,
    workflow: { ...entry.workflow, status, pullRequest: { ...pullRequest, status } },
  });

  /** @type {WorkflowPullRequest} */
  let newPullRequest;

  try {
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
  if (status === 'pending_publish' && editable.includes(prevStatus)) {
    // Pinned to the commit verified, not whatever the backend reports now
    const { headSHA } = entry.workflow.pullRequest;

    await reviewPullRequest({ ...newPullRequest, headSHA }, true, async () => {
      await verifyReviewedEntry(workflow, entry, reviewedHeadSHA);
    });
  } else if (prevStatus === 'pending_publish' && editable.includes(status)) {
    await reviewPullRequest(newPullRequest, false);
  }

  return updatedEntry;
};
