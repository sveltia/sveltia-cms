import { generateUUID } from '@sveltia/utils/crypto';

import { planAssetDeletion } from '$lib/services/assets/data/cascade';
import { getAssetMetadataPath } from '$lib/services/assets/metadata';
import {
  applyMergedAssetMetadata,
  getAssetMetadataChanges,
} from '$lib/services/assets/metadata-changes';
import { isInCmsFolder } from '$lib/services/assets/reserved';
import { allAssets } from '$lib/services/assets/state';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { createEntryChangedRefusal } from '$lib/services/backends/git/shared/publish-refusal';
import { toRepoChanges } from '$lib/services/backends/root-dir';
import { getCommitAuthor } from '$lib/services/backends/save';
import { forgetDeployments, productionSHA } from '$lib/services/deployments';
import { followMergedCommit } from '$lib/services/deployments/resolve';
import {
  ASSET_BRANCH_COLLECTION,
  assetRequests,
  getAssetPathOfFile,
  getDeletedAssetPaths,
  isAssetRequestBranch,
} from '$lib/services/workflow/asset-branch';
import {
  mergeWorkflowAssets,
  publishWorkflowAssets,
  removeMergedAwayAssets,
  removeWorkflowAssets,
} from '$lib/services/workflow/asset-list';
import { canManageAssetRequest, canPublishAssetRequest } from '$lib/services/workflow/asset-stages';
import { getBranchName, parseBranchName } from '$lib/services/workflow/branch';
import {
  applyMovedRequest,
  removeByBranch,
  upsertByBranch,
} from '$lib/services/workflow/branch-list';
import { assertListedFiles, assertMergeable } from '$lib/services/workflow/merge-rules';
import { getWorkflowService } from '$lib/services/workflow/service';
import {
  recordApproval,
  verifyBeforeApproval,
  withdrawRecordedApproval,
} from '$lib/services/workflow/status';
import { createPullRequestTitle } from '$lib/services/workflow/title';
import { applyCommitToFiles } from '$lib/services/workflow/unpublished-store';
import { classifyPath } from '$lib/services/workflow/verify';

/**
 * @import {
 * Asset,
 * ChangeResults,
 * CommitOptions,
 * FileChange,
 * WorkflowMergeState,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Get the open asset pull request that changes the file at the given path, or the metadata of the
 * asset at that path, if any.
 * @param {string} path File path.
 * @returns {WorkflowPullRequest | undefined} Pull request.
 */
const findRequestByPath = (path) => {
  // A change to the metadata of an asset goes with the pull request that holds the asset
  const assetPath = getAssetPathOfFile(path);
  const metadataPath = getAssetMetadataPath(assetPath);

  return assetRequests.current.find(({ files }) =>
    files.some((file) => file.path === assetPath || file.path === metadataPath),
  );
};

/**
 * Get the branch of the given pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {string} Branch name.
 */
const getBranch = ({ branch }) => branch;

/**
 * Replace or append the given pull request in the {@link assetRequests} store.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 */
const upsertAssetRequest = (pullRequest) => {
  assetRequests.current = upsertByBranch(assetRequests.current, pullRequest, getBranch);
};

/**
 * Remove the pull request of the given branch from the {@link assetRequests} store.
 * @param {string} branch Branch name.
 */
const removeAssetRequest = (branch) => {
  assetRequests.current = removeByBranch(assetRequests.current, branch, getBranch);
};

/**
 * Save the given asset changes to a pull request of their own, rather than to the configured
 * branch. Replacing an asset that is still waiting for review adds to its pull request.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes Changes to commit.
 * @param {Asset[]} args.savingAssets Assets being saved.
 * @param {CommitOptions} args.options Commit options.
 * @returns {Promise<ChangeResults>} Change results.
 */
export const saveAssetRequest = async ({ changes, savingAssets, options }) => {
  const workflow = getWorkflowService();
  const commitOptions = await promptCommitMessage(changes, options);

  // All the files go to the pull request that holds any of them already. A save that spans more
  // than one would leave the same path in two pull requests, so it’s refused
  const existingRequests = [
    ...new Set(changes.map(({ path }) => findRequestByPath(path)).filter((request) => !!request)),
  ];

  if (existingRequests.length > 1) {
    throw createLocalizedError(
      'The files are waiting for review in more than one pull request.',
      'assets_replacement_spans_reviews',
    );
  }

  const [existing] = existingRequests;

  const branch =
    existing?.branch ??
    getBranchName({ collectionName: ASSET_BRANCH_COLLECTION, slug: generateUUID().slice(0, 8) });

  const allChanges = [
    ...changes,
    ...getAssetMetadataChanges(changes, { branchFiles: existing?.files, clearOrphans: true }),
  ];

  const { commit, pullRequest } = await workflow.savePullRequest({
    changes: allChanges,
    options: commitOptions,
    branch,
    title: createPullRequestTitle(toRepoChanges(changes), commitOptions),
    status: 'draft',
    pullRequest: existing,
  });

  const commitAuthor = getCommitAuthor();
  const { date: commitDate } = commit;

  upsertAssetRequest({
    ...pullRequest,
    headSHA: commit.sha,
    files: applyCommitToFiles(pullRequest.files, allChanges, commit),
  });

  const savedAssets = savingAssets.map((asset) => ({
    ...asset,
    sha: commit.files[asset.path]?.sha ?? asset.sha,
    commitAuthor,
    commitDate,
    workflow: { branch },
  }));

  mergeWorkflowAssets(savedAssets);

  return { commit: { ...commit, author: commitAuthor }, savedEntries: [], savedAssets };
};

/**
 * Check whether the CMS would list the file at the given path as an asset, or as the metadata of
 * one. A file outside every media folder, such as a workflow definition or a script, isn’t shown
 * anywhere, so the user can’t have reviewed it.
 * @param {string} path File path.
 * @returns {boolean} Result.
 */
const isListedAsAsset = (path) => {
  const type = classifyPath(path)?.type;

  return type === 'asset' || type === 'assetMetadata';
};

/**
 * Check that the given pull request can be merged as the CMS has shown it: it goes to the
 * configured branch from a branch of the configured repository, its branch points at the commit the
 * CMS has seen, and every file it changes is one the CMS has listed, a regular file listed as an
 * asset or the metadata of one, outside the folder the CMS is served from. The path and mode checks
 * are the ones made for the assets of an entry; see `merge-rules.js`.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @throws {Error} A `PUBLISH_REFUSED` error when the pull request can’t be merged.
 */
export const verifyAssetRequest = (pullRequest, state) => {
  assertMergeable(pullRequest, state);

  // Every file is one the user has been shown, and an asset or the metadata of one, as the review
  // lists what is deleted and what has its metadata edited as well as what is uploaded
  assertListedFiles(
    pullRequest,
    state,
    ({ path, status }) => status === 'renamed' || isInCmsFolder(path) || !isListedAsAsset(path),
  );
};

/**
 * Make sure the signed-in user may do what they asked to a pull request, as the interface only
 * offers it when they can. A stale board, or another tab, may still send it.
 * @param {boolean} allowed Whether the action is allowed.
 * @throws {Error} A localized error when it isn’t.
 */
const assertAllowed = (allowed) => {
  if (!allowed) {
    throw createLocalizedError('The action is not allowed now.', 'asset_request_not_allowed');
  }
};

/**
 * Make sure no entry uses the assets the given pull request deletes. The check made when the
 * deletion was saved can’t know about an entry that has come to use the file since, which would be
 * left with a broken reference.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @throws {Error} A localized error when an entry uses a file that is about to be deleted.
 */
const assertDeletedAssetsUnused = async ({ files }) => {
  const deleted = getDeletedAssetPaths(files);

  if (!deleted.size) {
    return;
  }

  const { targets, blockers } = await planAssetDeletion(
    allAssets.current.filter(({ path }) => deleted.has(path)),
  );

  if (targets.length || blockers.length) {
    throw createLocalizedError('Entries use the files to be deleted.', 'assets_deletion_now_used');
  }
};

/**
 * Publish the given asset pull request by merging it, and make its assets regular ones.
 * @param {WorkflowPullRequest} pullRequest Pull request, as the user has reviewed it.
 * @returns {Promise<void>}
 * @throws {Error} When the pull request can’t be merged, or the branch has changed since.
 */
export const publishAssetRequest = async (pullRequest) => {
  const workflow = getWorkflowService();
  const current = assetRequests.current.find(({ branch }) => branch === pullRequest.branch);

  // Nothing is merged that the user hasn’t seen
  if (!current || current.headSHA !== pullRequest.headSHA) {
    throw createEntryChangedRefusal();
  }

  // The stage and the permission may have changed since the user was shown the button
  assertAllowed(canManageAssetRequest(current) && canPublishAssetRequest(current));

  const mergeState = await workflow.fetchMergeState(current);

  verifyAssetRequest(current, mergeState);
  await assertDeletedAssetsUnused(current);

  // A pull request in the drafting stage is kept as a draft, which the Git service won’t merge
  const ready = await workflow.updateStatus(current, 'pending_publish');
  const previousSHA = productionSHA.current;

  await workflow.publish({ ...ready, headSHA: current.headSHA });
  removeAssetRequest(current.branch);
  publishWorkflowAssets(current.branch);
  removeMergedAwayAssets(getDeletedAssetPaths(current.files));
  applyMergedAssetMetadata(mergeState.files, current.files);
  forgetDeployments([current.headSHA]);
  await followMergedCommit(previousSHA);
};

/**
 * Move the given asset pull request to the given review stage, which changes the label and the
 * draft state of the pull request on the Git service. Moving it to the ready stage also approves
 * it, and moving it back withdraws the approval; see {@link recordApproval} and
 * {@link withdrawRecordedApproval}.
 * @param {WorkflowPullRequest} pullRequest Pull request, as the user has seen it.
 * @param {WorkflowStatus} status New status.
 * @param {object} [options] Options.
 * @param {string} [options.reviewBody] Text of a review approving the files, submitted with the
 * approval.
 * @param {boolean} [options.skipReviewReload] See {@link recordApproval}.
 * @returns {Promise<void>}
 * @throws {Error} When the pull request is no longer in the store, or can’t be updated, including,
 * with a `PUBLISH_REFUSED` message, when it can’t be approved; see {@link verifyBeforeApproval}.
 */
export const moveAssetRequest = async (
  pullRequest,
  status,
  { reviewBody, skipReviewReload } = {},
) => {
  const current = assetRequests.current.find(({ branch }) => branch === pullRequest.branch);

  if (!current) {
    throw createEntryChangedRefusal();
  }

  assertAllowed(canManageAssetRequest(current));

  const workflow = getWorkflowService();
  const approving = status === 'pending_publish' && current.status !== 'pending_publish';

  // Nothing is approved that the user hasn’t seen
  if (approving && current.headSHA !== pullRequest.headSHA) {
    throw createEntryChangedRefusal();
  }

  const verified = approving
    ? await verifyBeforeApproval(current, async () => {
        verifyAssetRequest(current, await workflow.fetchMergeState(current));
      })
    : undefined;

  const updated = await workflow.updateStatus(current, status);

  // Keeps what has been saved in this tab meanwhile
  assetRequests.current = applyMovedRequest(assetRequests.current, current.branch, updated, status);

  if (verified) {
    // Pinned to the commit verified, not whatever the backend reports now
    await recordApproval(
      { ...current, ...updated, headSHA: current.headSHA },
      { verify: verified, body: reviewBody, skipReviewReload },
    );
  }

  // The approval given for the ready stage doesn’t outlive it
  if (current.status === 'pending_publish' && status !== 'pending_publish') {
    await withdrawRecordedApproval(current, { skipReviewReload });
  }
};

/**
 * Discard the given asset pull request, which closes it and deletes its branch, and take its assets
 * off the asset list.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<void>}
 */
export const discardAssetRequest = async (pullRequest) => {
  assertAllowed(canManageAssetRequest(pullRequest));
  await getWorkflowService().discard(pullRequest);
  removeAssetRequest(pullRequest.branch);
  removeWorkflowAssets(pullRequest.branch);
  forgetDeployments([pullRequest.headSHA]);
};

/**
 * Check whether the given branch is that of an asset pull request of this site and the branch it
 * works on, not one of another base branch, or of another site in a monorepo.
 * @param {string} branch Branch name.
 * @returns {boolean} Result.
 */
const isOwnAssetBranch = (branch) => {
  const parsed = isAssetRequestBranch(branch) ? parseBranchName(branch) : undefined;

  return parsed?.collectionName === ASSET_BRANCH_COLLECTION && !parsed.rootDirMissing;
};

/**
 * Get the asset pull requests of this repository from the given ones. One opened from a fork is
 * never merged from the CMS, so it isn’t listed.
 * @param {WorkflowPullRequest[]} pullRequests All the open pull requests.
 * @returns {WorkflowPullRequest[]} Asset pull requests.
 */
export const getOwnAssetRequests = (pullRequests) =>
  pullRequests.filter(({ branch, fork }) => !fork && isOwnAssetBranch(branch));

/**
 * Replace the {@link assetRequests} store with the asset pull requests among the given ones, as
 * read from the backend, and drop the assets of any that has gone. A pull request saved or changed
 * in this tab while the request was on its way is newer than what the request reports, so it’s
 * left as it is.
 * @param {WorkflowPullRequest[]} pullRequests All the open pull requests.
 * @param {WorkflowPullRequest[]} [before] The store as it stood before the request was made.
 * Default: as it stands now.
 * @returns {Set<string>} Branches whose pull request was taken from the given ones and has changed,
 * so their assets are to be refreshed.
 */
export const syncAssetRequests = (pullRequests, before = assetRequests.current) => {
  const open = getOwnAssetRequests(pullRequests);
  const current = new Map(assetRequests.current.map((request) => [request.branch, request]));
  const previous = new Map(before.map((request) => [request.branch, request]));
  const openBranches = new Set(open.map(({ branch }) => branch));
  /**
   * Check whether the given pull request has been saved or changed in this tab since `before`.
   * @param {WorkflowPullRequest} request Pull request in the store.
   * @returns {boolean} Result.
   */
  const isNewer = (request) => previous.get(request.branch) !== request;
  /** @type {Set<string>} */
  const taken = new Set();

  const gone = [...current.values()].filter(
    (request) => !openBranches.has(request.branch) && !isNewer(request),
  );

  gone.forEach(({ branch }) => removeWorkflowAssets(branch));

  assetRequests.current = [
    ...open.flatMap((request) => {
      const local = current.get(request.branch);

      if (local && isNewer(local)) {
        return [local];
      }

      // Published or discarded in this tab while the pull requests were on their way
      if (!local && previous.has(request.branch)) {
        return [];
      }

      // Nothing has changed on the branch since, so its assets are up to date
      if (
        !previous.has(request.branch) ||
        previous.get(request.branch)?.headSHA !== request.headSHA
      ) {
        taken.add(request.branch);
      }

      return [request];
    }),
    ...[...current.values()].filter(
      (request) => !openBranches.has(request.branch) && isNewer(request),
    ),
  ];

  return taken;
};

/**
 * Check whether any of the asset pull requests in the store is no longer among the given ones,
 * which most likely means it has been merged on the Git service.
 * @param {WorkflowPullRequest[]} pullRequests All the open pull requests.
 * @param {WorkflowPullRequest[]} [before] The store as it stood before the request was made.
 * Default: as it stands now.
 * @returns {boolean} Result.
 */
export const hasGoneAssetRequest = (pullRequests, before = assetRequests.current) => {
  const openBranches = new Set(pullRequests.map(({ branch }) => branch));

  return before.some(({ branch }) => !openBranches.has(branch));
};
