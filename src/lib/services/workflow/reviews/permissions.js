/*
 * What the signed-in user can do with the reviews of a pull request. The main bundle can read this,
 * so it imports nothing that is only loaded on demand.
 */

import { isReadonly } from '$lib/services/config/readonly';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { isAssetRequestBranch } from '$lib/services/workflow/asset-branch';
import { getAssetRequestStage, getAssetRequestStages } from '$lib/services/workflow/asset-stages';
import { getChangeSetStage, getChangeSetStages } from '$lib/services/workflow/change-set-stages';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';
import { isBotSession } from '$lib/services/workflow/reviews/session';
import {
  getStageOfEntry,
  getStagesOfEntry,
  getWorkflowStages,
} from '$lib/services/workflow/stages';

/**
 * @import {
 * ReviewVerdict,
 * UnpublishedEntry,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 * @import { Collection } from '$lib/types/public';
 */

/**
 * A pull request with its stage and collection.
 * @typedef {object} StagedPullRequest
 * @property {WorkflowPullRequest} pullRequest Pull request.
 * @property {WorkflowStatus} status Stage.
 * @property {Collection} [collection] Collection.
 */

/**
 * What is under review: an unpublished entry, the pull request of files changed in the Asset
 * Library or of a change set, or a pull request with its stage and collection.
 * @typedef {UnpublishedEntry | WorkflowPullRequest | StagedPullRequest} ReviewSubject
 */

/**
 * Permissions of the signed-in user.
 * @typedef {object} ReviewPermissions
 * @property {boolean} canComment Comment, reply and resolve.
 * @property {boolean} canRequestChanges Ask for changes.
 * @property {boolean} canApprove Approve.
 * @property {boolean} canRequestReviewers Ask others for a review.
 * @property {boolean} isAuthor Whether the user is the author, who can’t give a verdict.
 */

/**
 * Details of what is under review.
 * @typedef {object} ReviewSubjectDetails
 * @property {WorkflowPullRequest} pullRequest Pull request.
 * @property {WorkflowStatus} stage Stage it’s in.
 * @property {WorkflowStatus[]} stages Stages it moves through.
 * @property {boolean} readonly Whether it can only be read.
 */

/**
 * Get the pull request, stages and collection of what is under review.
 * @param {any} subject What is under review.
 * @returns {ReviewSubjectDetails} Details.
 */
export const getReviewSubject = (subject) => {
  if ('workflow' in subject) {
    const { pullRequest, collectionName, fileName } = subject.workflow;
    const collection = getCollection(collectionName);

    return {
      pullRequest,
      stage: getStageOfEntry(subject),
      stages: getStagesOfEntry(subject),
      readonly: isReadonly({
        collection,
        collectionFile:
          collection && fileName ? getCollectionFile(collection, fileName) : undefined,
      }),
    };
  }

  if ('branch' in subject) {
    const isAsset = isAssetRequestBranch(subject.branch);

    return {
      pullRequest: subject,
      stage: isAsset ? getAssetRequestStage(subject) : getChangeSetStage(subject),
      stages: isAsset ? getAssetRequestStages(subject) : getChangeSetStages(subject),
      readonly: isReadonly(),
    };
  }

  const { pullRequest, status, collection } = subject;

  return {
    pullRequest,
    stage: status,
    stages: getWorkflowStages(collection),
    readonly: isReadonly({ collection }),
  };
};

/**
 * Get what the signed-in user can do with the reviews of a pull request. Nothing can be done with a
 * pending deletion, with Preview Workflow, which has no review stage, or before there is a pull
 * request.
 * @param {ReviewSubject} subject What is under review.
 * @param {object} [options] Options.
 * @param {boolean} [options.isBranchAuthor] Whether a commit on the workflow branch is the user’s,
 * which decides who the author is when the user posts through the bot account of Sveltia CMS
 * Additions; see `isOwnCommitEmail()`. The bot opens the pull requests, so it says nothing there.
 * @returns {ReviewPermissions} Permissions.
 */
export const getReviewPermissions = (subject, { isBranchAuthor = false } = {}) => {
  const { pullRequest, stage, stages, readonly } = getReviewSubject(subject);
  const isAuthor = isBotSession() ? isBranchAuthor : isPullRequestAuthor(pullRequest);

  const active =
    !readonly &&
    pullRequest.number !== undefined &&
    stage !== 'pending_deletion' &&
    stages.length > 1;

  // An Open Authoring contributor can only talk about their own pull request
  const contributor = openAuthoring.current;
  const canJudge = active && !contributor && !isAuthor;

  return {
    canComment: active && (!contributor || isAuthor),
    canRequestChanges: canJudge,
    // The CMS doesn’t show all a fork holds, so it’s approved on the Git service
    canApprove: canJudge && !pullRequest.fork,
    canRequestReviewers: active && !contributor,
    isAuthor,
  };
};

/**
 * Check whether the user’s permissions allow a review with the given outcome.
 * @param {ReviewVerdict} verdict Outcome.
 * @param {ReviewPermissions} permissions Permissions.
 * @returns {boolean} Result.
 */
export const canGiveVerdict = (verdict, { canApprove, canRequestChanges, canComment }) =>
  ({ approved: canApprove, changes_requested: canRequestChanges, commented: canComment })[verdict];
