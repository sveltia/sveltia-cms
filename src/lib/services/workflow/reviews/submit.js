/*
 * Submitting reviews, comments and reviewer requests. This is in the `workflow` chunk.
 */

import { _ } from '@sveltia/i18n';

import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { createEntryChangedRefusal } from '$lib/services/backends/git/shared/publish-refusal';
import { isReadonly } from '$lib/services/config/readonly';
import { getUnpublishedEntryByBranch } from '$lib/services/workflow';
import { assetRequests, isAssetRequestBranch } from '$lib/services/workflow/asset-branch';
import { verifyAssetRequest } from '$lib/services/workflow/asset-requests';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { verifyChangeSet } from '$lib/services/workflow/change-sets';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';
import { loadReviewActivity } from '$lib/services/workflow/reviews/load';
import {
  canGiveVerdict,
  getReviewPermissions,
  getReviewSubject,
} from '$lib/services/workflow/reviews/permissions';
import {
  buildReplyBody,
  buildResolveBody,
  buildReviewBody,
  escapeUserText,
} from '$lib/services/workflow/reviews/records';
import { getReviewSignature, isBotSession } from '$lib/services/workflow/reviews/session';
import { getWorkflowService } from '$lib/services/workflow/service';
import { approveEntry, recordApproval, updateWorkflowStatus } from '$lib/services/workflow/status';

/**
 * @import {
 * ReviewUser,
 * ReviewVerdict,
 * UnpublishedEntry,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 * @import { ReviewSubject } from '$lib/services/workflow/reviews/permissions';
 * @import { FieldComment } from '$lib/services/workflow/reviews/records';
 */

export { getReviewPermissions };

/**
 * Keys of what is being submitted, so a second click doesn’t post it again.
 * @type {Set<string>}
 */
const inFlight = new Set();

/**
 * Run a submission unless the same one is under way.
 * @param {string} key Key of the submission.
 * @param {() => Promise<void>} submit Function that submits.
 * @returns {Promise<void>}
 * @throws {Error} A localized error when it’s already being submitted.
 */
const guard = async (key, submit) => {
  if (inFlight.has(key)) {
    throw createLocalizedError('Already being submitted.', 'workflow.review.already_submitting');
  }

  inFlight.add(key);

  try {
    await submit();
  } finally {
    inFlight.delete(key);
  }
};

/**
 * Check that the signed-in user can do something.
 * @param {boolean} allowed Whether they can.
 * @throws {Error} A localized error when they can’t.
 */
const assertAllowed = (allowed) => {
  if (!allowed) {
    throw createLocalizedError('Not allowed to review.', 'workflow.review.not_allowed');
  }
};

/**
 * Submit a review that doesn’t approve the pull request. A review with a verdict posted through the
 * bot account is a comment on the Git service, which wouldn’t let the bot judge its own pull
 * request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {ReviewVerdict} verdict Verdict. `approved` is only submitted as a comment.
 * @param {string} body Body.
 * @returns {Promise<void>}
 */
const submitFeedback = async (pullRequest, verdict, body) => {
  await getWorkflowService().submitReview(pullRequest, {
    verdict: verdict === 'changes_requested' && !isBotSession() ? 'changes_requested' : 'commented',
    body,
  });
};

/**
 * Check that the pull request is still at the commit reviewed, asking the Git service, as the CMS
 * may not have heard of a new commit yet. Only the head is compared: feedback on a pull request
 * that can’t be merged is fine, so the head of its branch is all that’s read. The branch of a
 * contributor’s fork may not be readable by a maintainer, e.g. in a private fork, so the pull
 * request itself is read for one of those.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string | undefined} reviewedHeadSHA Head commit shown to the user.
 * @returns {Promise<void>}
 * @throws {Error} A `PUBLISH_REFUSED` error when it has moved on.
 */
const assertHeadUnchanged = async (pullRequest, reviewedHeadSHA) => {
  const workflow = getWorkflowService();

  const headSHA = pullRequest.fork
    ? (await workflow.fetchMergeState(pullRequest)).headSHA
    : await workflow.fetchBranchHead(pullRequest.branch);

  // A branch that’s gone has no head, which counts as a change
  if (!headSHA || headSHA !== reviewedHeadSHA) {
    throw createEntryChangedRefusal();
  }
};

/**
 * Change the stage after a review has been submitted, saying so if that fails, as the review
 * mustn’t be submitted twice.
 * @param {() => Promise<unknown>} move Function that changes the stage.
 * @returns {Promise<void>}
 * @throws {Error} With `cause.reviewSubmitted` set, when the stage can’t be changed.
 */
const moveAfterReview = async (move) => {
  try {
    await move();
  } catch (/** @type {any} */ ex) {
    throw new Error(_('workflow.review.submitted_but_not_moved'), {
      cause: { reviewSubmitted: true, error: ex },
    });
  }
};

/**
 * Read the conversation again after something has been posted. This is the one read after a review,
 * so the status change it makes is told not to read it as well.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<void>}
 */
const reloadActivity = async (pullRequest) => {
  await loadReviewActivity(pullRequest, { force: true });
};

/**
 * Options for moving what is reviewed.
 * @typedef {object} MoveOptions
 * @property {string} [reviewBody] Text of a review approving it.
 * @property {boolean} [skipReviewReload] Whether not to read the reviews again.
 */

/**
 * What is reviewed, with how to move and approve it.
 * @typedef {object} ReviewTarget
 * @property {ReviewSubject} subject Entry or pull request, from the store.
 * @property {(status: WorkflowStatus, options?: MoveOptions) => Promise<unknown>} move
 * Function that changes the stage. Moving to the ready stage approves the pull request, with the
 * review body passed along.
 * @property {(reviewBody: string) => Promise<void>} approve Function that approves the pull request
 * without moving it.
 */

/**
 * Submit a review. Asking for changes moves what is reviewed back to the drafting stage; approving
 * it moves it to the ready stage, which approves its pull request, while one already there, or
 * without that stage, is only approved.
 * @param {object} args Arguments.
 * @param {string} args.branch Workflow branch.
 * @param {() => ReviewTarget | undefined} args.getTarget Function that finds what is reviewed,
 * returning `undefined` if it’s gone.
 * @param {string | undefined} args.reviewedHeadSHA Head commit shown to the user.
 * @param {ReviewVerdict} args.verdict Verdict.
 * @param {string} [args.summary] Summary.
 * @param {FieldComment[]} [args.comments] Comments.
 * @param {boolean} [args.isBranchAuthor] See `getReviewPermissions()`.
 * @returns {Promise<void>}
 * @throws {Error} When the review isn’t allowed, the pull request has changed, or it can’t be
 * submitted. With `cause.reviewSubmitted` set, the review has been submitted and only the stage
 * couldn’t be changed.
 */
const submitReview = async ({
  branch,
  getTarget,
  reviewedHeadSHA,
  verdict,
  summary = '',
  comments = [],
  isBranchAuthor = false,
}) => {
  await guard(`review:${branch}`, async () => {
    const target = getTarget();

    if (!target) {
      throw createEntryChangedRefusal();
    }

    const { subject, move, approve } = target;
    const { pullRequest, stage, stages } = getReviewSubject(subject);

    assertAllowed(canGiveVerdict(verdict, getReviewPermissions(subject, { isBranchAuthor })));

    if (pullRequest.headSHA !== reviewedHeadSHA) {
      throw createEntryChangedRefusal();
    }

    const body = buildReviewBody({
      verdict,
      commit: reviewedHeadSHA,
      summary,
      comments,
      by: getReviewSignature(),
    });

    try {
      if (verdict !== 'approved') {
        await assertHeadUnchanged(pullRequest, reviewedHeadSHA);
        await submitFeedback(pullRequest, verdict, body);

        if (verdict === 'changes_requested' && stage !== 'draft') {
          await moveAfterReview(() => move('draft', { skipReviewReload: true }));
        }
      } else if (stage !== 'pending_publish' && stages.includes('pending_publish')) {
        await move('pending_publish', { reviewBody: body, skipReviewReload: true });
      } else {
        await approve(body);
      }
    } finally {
      await reloadActivity(pullRequest);
    }
  });
};

/**
 * Submit a review of an unpublished entry. See {@link submitReview}.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Entry.
 * @param {string | undefined} args.reviewedHeadSHA Head commit shown to the user.
 * @param {ReviewVerdict} args.verdict Verdict.
 * @param {string} [args.summary] Summary.
 * @param {FieldComment[]} [args.comments] Field comments.
 * @param {boolean} [args.isBranchAuthor] See `getReviewPermissions()`.
 * @returns {Promise<void>}
 * @throws {Error} See {@link submitReview}.
 */
export const submitEntryReview = async ({ entry, ...args }) => {
  const { reviewedHeadSHA } = args;
  const { branch } = entry.workflow.pullRequest;

  await submitReview({
    ...args,
    branch,
    /**
     * Find the entry.
     * @returns {ReviewTarget | undefined} Entry.
     */
    getTarget: () => {
      const current = getUnpublishedEntryByBranch(branch);

      return current
        ? {
            subject: current,
            /**
             * Change the stage.
             * @type {ReviewTarget['move']}
             */
            move: (status, options) =>
              updateWorkflowStatus(current, status, { reviewedHeadSHA, ...options }),
            /**
             * Approve the entry.
             * @type {ReviewTarget['approve']}
             */
            approve: (reviewBody) =>
              approveEntry(current, { reviewedHeadSHA, reviewBody, skipReviewReload: true }),
          }
        : undefined;
    },
  });
};

/**
 * Submit a review of the files changed in the Asset Library or of a change set. See
 * {@link submitReview}.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {string | undefined} args.reviewedHeadSHA Head commit shown to the user.
 * @param {ReviewVerdict} args.verdict Verdict.
 * @param {string} [args.summary] Summary.
 * @param {FieldComment[]} [args.comments] Comments.
 * @param {ReviewTarget['move']} args.move Function that changes the stage.
 * @param {boolean} [args.isBranchAuthor] See `getReviewPermissions()`.
 * @returns {Promise<void>}
 * @throws {Error} See {@link submitReview}.
 */
export const submitRequestReview = async ({ pullRequest: { branch }, move, ...args }) => {
  const isAsset = isAssetRequestBranch(branch);

  await submitReview({
    ...args,
    branch,
    /**
     * Find the pull request.
     * @returns {ReviewTarget | undefined} Pull request.
     */
    getTarget: () => {
      const current = (isAsset ? assetRequests : changeSetRequests).current.find(
        (request) => request.branch === branch,
      );

      return current
        ? {
            subject: current,
            move,
            /**
             * Approve the pull request.
             * @type {ReviewTarget['approve']}
             */
            approve: (reviewBody) =>
              recordApproval(current, {
                /**
                 * Check that the pull request holds only what the CMS has shown.
                 */
                verify: async () => {
                  const state = await getWorkflowService().fetchMergeState(current);

                  await (isAsset ? verifyAssetRequest : verifyChangeSet)(current, state);
                },
                body: reviewBody,
                skipReviewReload: true,
              }),
          }
        : undefined;
    },
  });
};

/**
 * Check that the user can talk about the pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 */
const assertCanDiscuss = (pullRequest) => {
  assertAllowed(
    pullRequest.number !== undefined &&
      !isReadonly() &&
      (!openAuthoring.current || isPullRequestAuthor(pullRequest)),
  );
};

/**
 * Post something to the conversation, then read it again.
 * @param {string} key Key of the submission.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {() => Promise<void>} post Function that posts.
 * @returns {Promise<void>}
 */
const postAndReload = async (key, pullRequest, post) => {
  await guard(`${pullRequest.number}:${key}`, async () => {
    assertCanDiscuss(pullRequest);
    await post();
    await reloadActivity(pullRequest);
  });
};

/**
 * Add a general comment.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} text Markdown.
 * @returns {Promise<void>}
 */
export const addComment = async (pullRequest, text) => {
  await postAndReload(`comment:${text}`, pullRequest, () =>
    getWorkflowService().addReviewComment(pullRequest, escapeUserText(text.trim())),
  );
};

/**
 * Reply to a field comment.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} id ID of the field comment.
 * @param {string} text Markdown.
 * @returns {Promise<void>}
 */
export const replyToComment = async (pullRequest, id, text) => {
  await postAndReload(`reply:${id}:${text}`, pullRequest, () =>
    getWorkflowService().addReviewComment(pullRequest, buildReplyBody(id, text)),
  );
};

/**
 * Resolve or reopen a field comment.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {{ id: string, label: string }} comment Field comment.
 * @param {boolean} resolved Whether to resolve it.
 * @returns {Promise<void>}
 */
export const resolveComment = async (pullRequest, { id, label }, resolved) => {
  await postAndReload(`resolve:${id}`, pullRequest, () =>
    getWorkflowService().addReviewComment(pullRequest, buildResolveBody(id, label, resolved)),
  );
};

/**
 * Reply to a thread started on the Git service.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} threadId Thread ID.
 * @param {string} text Markdown.
 * @returns {Promise<void>}
 */
export const replyToThread = async (pullRequest, threadId, text) => {
  await postAndReload(`thread:${threadId}:${text}`, pullRequest, () =>
    getWorkflowService().replyToThread(pullRequest, threadId, escapeUserText(text.trim())),
  );
};

/**
 * Resolve or reopen a thread started on the Git service.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} threadId Thread ID.
 * @param {boolean} resolved Whether to resolve it.
 * @returns {Promise<void>}
 */
export const resolveThread = async (pullRequest, threadId, resolved) => {
  await postAndReload(`thread:${threadId}`, pullRequest, () =>
    getWorkflowService().resolveThread(pullRequest, threadId, resolved),
  );
};

/**
 * List who can be asked to review.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<ReviewUser[]>} Users.
 */
export const fetchReviewerCandidates = async (pullRequest) =>
  getWorkflowService().fetchReviewerCandidates(pullRequest);

/**
 * Ask someone for a review, or withdraw the request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {ReviewUser} reviewer User.
 * @param {boolean} requested Whether to ask.
 * @returns {Promise<void>}
 */
export const setReviewerRequest = async (pullRequest, reviewer, requested) => {
  assertAllowed(!openAuthoring.current);

  await postAndReload(`reviewer:${reviewer.login}`, pullRequest, () =>
    getWorkflowService().setReviewerRequest(pullRequest, reviewer, requested),
  );
};
