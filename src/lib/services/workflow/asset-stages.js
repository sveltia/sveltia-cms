/*
 * The review stages of the asset pull requests, which the details of an asset in the main bundle
 * and the Editorial Workflow board both read. Moving a pull request between stages is in
 * `asset-requests.js`, which is loaded on demand.
 */

import { assetsLocked } from '$lib/services/assets/folders';
import { allAssets } from '$lib/services/assets/state';
import { mergeLockedBranch } from '$lib/services/backends/branch-access';
import { isReadonly } from '$lib/services/config/readonly';
import { getCollection } from '$lib/services/contents/collection';
import { getChangedPaths } from '$lib/services/utils/file-changes';
import { getAssetPathOfFile } from '$lib/services/workflow/asset-branch';
import {
  getAssetCollectionNames,
  isExternalReviewCollection,
} from '$lib/services/workflow/external-review';
import {
  getCollectionPublishModeOptions,
  getWorkflowStages,
  resolveStage,
} from '$lib/services/workflow/stages';

/**
 * @import {
 * Asset,
 * InternalCollection,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Get the collections whose publish modes decide the stages of the given asset pull request: those
 * the media folders of the assets it uploads, deletes or edits the metadata of belong to. A file
 * that isn’t listed any more is matched by path. One in the global media folder, or outside the
 * media folders, follows the publish mode of the site, which is stood for by `undefined`. Of the
 * collections sharing a folder, one reviewed externally always counts.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {Asset[]} [assets] Assets from the asset list. Default: all assets.
 * @returns {(InternalCollection | undefined)[]} Collections, at least one.
 */
export const getAssetRequestCollections = (request, assets = allAssets.current) => {
  // The metadata file of an asset stands for the asset
  const paths = new Set(getChangedPaths(request.files).map(getAssetPathOfFile));

  const listed = assets.filter(
    ({ path, workflow }) => workflow?.branch === request.branch || paths.has(path),
  );

  const listedPaths = new Set(listed.map(({ path }) => path));
  const names = new Set(listed.map(({ folder }) => folder?.collectionName));

  paths.forEach((path) => {
    const candidates = getAssetCollectionNames(path);

    if (!listedPaths.has(path)) {
      (candidates.length ? candidates : [undefined]).forEach((name) => names.add(name));
    } else {
      candidates
        .filter((name) => name && isExternalReviewCollection(getCollection(name)))
        .forEach((name) => names.add(name));
    }
  });

  return names.size
    ? [...names].map((name) => (name ? getCollection(name) : undefined))
    : [undefined];
};

/**
 * Get the stages the given asset pull request moves through. A pull request that changes the files
 * of several collections follows the one with the most stages, so no review is skipped. See
 * {@link getWorkflowStages}.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {Asset[]} [assets] Assets from the asset list. Default: all assets.
 * @returns {WorkflowStatus[]} Stages, ordered from the earliest to the latest.
 */
export const getAssetRequestStages = (request, assets) =>
  getAssetRequestCollections(request, assets)
    .map((collection) => getWorkflowStages(collection))
    .reduce((longest, stages) => (stages.length > longest.length ? stages : longest));

/**
 * Get the stage the given asset pull request is in. See {@link resolveStage}.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {Asset[]} [assets] Assets from the asset list. Default: all assets.
 * @returns {WorkflowStatus} Stage.
 */
export const getAssetRequestStage = (request, assets) =>
  resolveStage(request.status, getAssetRequestStages(request, assets));

/**
 * Get the stage that comes after the one the given asset pull request is in.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {Asset[]} [assets] Assets from the asset list. Default: all assets.
 * @returns {WorkflowStatus | undefined} Next stage, or `undefined` in the last stage.
 */
export const getNextAssetRequestStage = (request, assets) => {
  const stages = getAssetRequestStages(request, assets);

  return stages[stages.indexOf(resolveStage(request.status, stages)) + 1];
};

/**
 * Check whether the given asset pull request is reviewed externally, which it is when any of the
 * collections it changes is.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {Asset[]} [assets] Assets from the asset list. Default: all assets.
 * @returns {boolean} Result.
 */
export const isAssetRequestReviewedExternally = (request, assets) =>
  getAssetRequestCollections(request, assets).some(isExternalReviewCollection);

/**
 * Check whether to link to the given asset pull request on the Git service in place of the Publish
 * control: it’s reviewed externally, and has left the drafting stage.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {Asset[]} [assets] Assets from the asset list. Default: all assets.
 * @returns {boolean} Result.
 */
export const canReviewAssetRequestExternally = (request, assets) =>
  !!request.url &&
  isAssetRequestReviewedExternally(request, assets) &&
  getAssetRequestStage(request, assets) !== 'draft';

/**
 * Check whether the given asset pull request can be published: it’s in the last stage, which is the
 * drafting stage with Preview Workflow, or the `direct_publish` option lets every collection it
 * changes skip the review. One reviewed externally can’t be.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {Asset[]} [assets] Assets from the asset list. Default: all assets.
 * @returns {boolean} Result.
 */
export const canPublishAssetRequest = (request, assets) =>
  !isAssetRequestReviewedExternally(request, assets) &&
  (!getNextAssetRequestStage(request, assets) ||
    getAssetRequestCollections(request, assets).every(
      (collection) => getCollectionPublishModeOptions(collection).directPublish,
    ));

/**
 * Check whether the signed-in user can move, publish or discard the given asset pull request, which
 * merges into the configured branch or deletes a branch. A viewer, an Open Authoring contributor
 * and a user who can’t merge can’t, and neither can anyone while the Asset Library is locked. A
 * pull request opened from a fork is reviewed and merged on the Git service instead.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {boolean} Result.
 */
export const canManageAssetRequest = (request) =>
  !assetsLocked.current &&
  !isReadonly() &&
  !request.fork &&
  request.canMerge !== false &&
  !mergeLockedBranch.current;
