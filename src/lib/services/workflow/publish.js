import { callEventHooks } from '$lib/services/api/events';
import { getAdditions } from '$lib/services/app/additions';
import { applyMergedAssetMetadata } from '$lib/services/assets/metadata-changes';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import { productionSHA } from '$lib/services/deployments';
import { followMergedCommit } from '$lib/services/deployments/resolve';
import { shareInFlight } from '$lib/services/utils/cache';
import { getDeletionSelection, publishingBranches } from '$lib/services/workflow';
import { trackDeployingEntry } from '$lib/services/workflow/deploy';
import { isReviewedExternally } from '$lib/services/workflow/external-review';
import { checkReviewedHead } from '$lib/services/workflow/merge-checks';
import { getWorkflowService } from '$lib/services/workflow/service';
import { updateWorkflowStatus } from '$lib/services/workflow/status';
import { settlePublishedEntry } from '$lib/services/workflow/unpublished-store';
import { verifyShownEntry } from '$lib/services/workflow/verify-entry';

/**
 * @import {
 * Entry,
 * InternalCollection,
 * InternalCollectionFile,
 * UnpublishedEntry,
 * WorkflowBackendService,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

/**
 * Resolve the arguments the event hooks need for the given unpublished entry.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {{ entry: UnpublishedEntry, collection: InternalCollection,
 * collectionFile: InternalCollectionFile | undefined } | undefined} Arguments, or `undefined` if
 * the collection is no longer configured, in which case no hook can be called.
 */
const getEventHookArgs = (entry) => {
  const { collectionName, fileName } = entry.workflow;
  const collection = getCollection(collectionName);

  if (!collection) {
    return undefined;
  }

  return {
    entry,
    collection,
    collectionFile: fileName ? getCollectionFile(collection, fileName) : undefined,
  };
};

/**
 * Resolve the arguments the event hooks need for the new entries that ride along in the pull
 * request of the given unpublished entry, which are published with it. An entry whose collection
 * is no longer configured has no hook to call.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {{ entry: Entry, collection: InternalCollection }[]} Arguments for each entry.
 */
const getCompanionHookArgs = (entry) =>
  (entry.workflow.companions ?? []).flatMap(({ collectionName, entry: companion }) => {
    const collection = getCollection(collectionName);

    return collection ? [{ entry: companion, collection }] : [];
  });

/**
 * Publishes in flight, keyed by workflow branch. See {@link publishWorkflowEntry}.
 * @type {Map<string, Promise<void>>}
 */
const pendingPublishes = new Map();

/**
 * Check that the pull request of the given unpublished entry can be merged from the CMS, and that
 * it holds what the user has been shown.
 * @param {WorkflowBackendService} workflow Workflow service.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {ReturnType<WorkflowBackendService['fetchMergeState']>} State of the pull request as
 * read right before the merge.
 * @throws {Error} When the pull request comes from a contributor’s fork or is reviewed externally,
 * or the check fails.
 */
const verifyWorkflowEntry = async (workflow, entry) => {
  const { pullRequest } = entry.workflow;

  // A contributor’s pull request is merged on the Git service, where the maintainer can review the
  // whole of it, including any changes the CMS doesn’t show; see `getPublishAction()`
  if (pullRequest.fork) {
    throw new Error('A pull request from a fork cannot be published from the CMS.');
  }

  // With the `external_review` option, the same goes for any pull request
  if (isReviewedExternally(entry)) {
    throw new Error('A pull request reviewed externally cannot be published from the CMS.');
  }

  // Before anything else happens; the merge is then pinned to the commit that was checked
  return verifyShownEntry(workflow, entry);
};

/**
 * Call the event hooks of the given type for the entry being merged, then for the new entries that
 * ride along in its pull request.
 * @param {'preUnpublish' | 'postUnpublish' | 'prePublish' | 'postPublish'} type Hook type.
 * @param {ReturnType<typeof getEventHookArgs>} hookArgs Arguments for the entry, if its collection
 * is still configured.
 * @param {ReturnType<typeof getCompanionHookArgs>} companionHookArgs Arguments for each entry
 * riding along.
 */
const callMergeHooks = async (type, hookArgs, companionHookArgs) => {
  if (hookArgs) {
    await callEventHooks({ ...hookArgs, type });
  }

  await Promise.all(companionHookArgs.map((args) => callEventHooks({ ...args, type })));
};

/**
 * Mark the pull request of a draft entry ready for review, which the Git service requires before it
 * merges it.
 * @param {UnpublishedEntry} entry Unpublished entry in the drafting stage.
 * @returns {Promise<WorkflowPullRequest>} Updated pull request.
 */
const markPullRequestReady = async (entry) =>
  (await updateWorkflowStatus(entry, 'pending_publish')).workflow.pullRequest;

/**
 * Merge the given pull request, and cancel any publish scheduled for its entry.
 * @param {WorkflowBackendService} workflow Workflow service.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {WorkflowPullRequest} pullRequest Pull request of the entry.
 */
const mergePullRequest = async (workflow, entry, pullRequest) => {
  await workflow.publish(pullRequest);
  // There’s nothing left to publish at a set time
  getAdditions()?.cancelEntrySchedule(entry);
};

/**
 * Get the entries a removal rewrote: those referencing the deleted one and the rest of the
 * selection it was deleted with. This has to be called while the deleted entry is still in the
 * store, as it’s what the references are matched against.
 * @param {UnpublishedEntry} entry Unpublished entry being removed.
 * @param {ReturnType<typeof getEventHookArgs>} hookArgs Collection of the entry, if it’s still
 * configured.
 * @returns {Map<string, Entry>} Entries keyed by ID.
 */
const getCascadedEntries = (entry, hookArgs) =>
  new Map(
    hookArgs
      ? planCascadeDelete({
          collection: hookArgs.collection,
          collectionFile: hookArgs.collectionFile,
          entries: getDeletionSelection(entry),
        }).targets.map(({ entry: target }) => [target.id, target])
      : [],
  );

/**
 * Get the paths of the files a pull request removes or moves elsewhere.
 * @param {Awaited<ReturnType<WorkflowBackendService['fetchMergeState']>>['files']} files Files of
 * the pull request.
 * @returns {Set<string>} Paths.
 */
const getRemovedPaths = (files) =>
  new Set(
    files.flatMap(({ status, path, previousPath }) =>
      status === 'removed' ? [path] : status === 'renamed' && previousPath ? [previousPath] : [],
    ),
  );

/**
 * Merge the pull request of the given unpublished entry, and move the entry from the unpublished
 * entry list to the regular entry list once it has.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Promise<void>}
 * @throws {Error} When the pull request comes from a contributor’s fork or is reviewed externally.
 */
const mergeWorkflowEntry = async (entry) => {
  const workflow = getWorkflowService();
  const { status } = entry.workflow;
  let { pullRequest } = entry.workflow;
  const deletion = status === 'pending_deletion';
  const hookArgs = getEventHookArgs(entry);
  // A removal has taken any new entry off the branch along with it; see `deleteWorkflowEntry()`
  const companionHookArgs = deletion ? [] : getCompanionHookArgs(entry);

  // Merging a removal is what takes the entry off the configured branch, so that’s when the
  // unpublish hooks fire. Nothing is being published, so the publish hooks don’t apply
  const [preType, postType] = deletion
    ? /** @type {const} */ (['preUnpublish', 'postUnpublish'])
    : /** @type {const} */ (['prePublish', 'postPublish']);

  const mergeState = await verifyWorkflowEntry(workflow, entry);

  await callMergeHooks(preType, hookArgs, companionHookArgs);

  // An entry in the drafting stage is kept as a draft pull request, which the Git service refuses
  // to merge. It’s published from there with Preview Workflow or direct publishing, so it’s marked
  // ready first, which also takes the draft marker off the pull request. This is left until the
  // hooks have let the publish go ahead, so an entry isn’t marked ready for nothing
  if (status === 'draft') {
    pullRequest = await markPullRequestReady(entry);
  }

  const previousSHA = productionSHA.current;

  await mergePullRequest(workflow, entry, pullRequest);

  // A removal also rewrote other entries, so the store is brought up to date with those as well, or
  // they would show the stale references until the next reload. The references are worked out again
  // rather than remembered from when the pull request was opened, because the entries may have been
  // reloaded since; this has to happen before the entry is settled, while it’s still in the store
  const cascadedEntries = getCascadedEntries(entry, deletion ? hookArgs : undefined);
  // The files the pull request removes or moves elsewhere are gone from the configured branch now,
  // which includes the assets stored with an entry that has been deleted or renamed. They’re still
  // on the asset list, as the pull request only added its own files there
  const removedPaths = getRemovedPaths(mergeState.files);

  settlePublishedEntry(entry, { deletion, cascadedEntries, removedPaths });
  applyMergedAssetMetadata(mergeState.files, pullRequest.files);
  // The merge put a new commit on the configured branch, so the production build to watch is a
  // different one now. The entry is listed as on its way until that build is done, so the head has
  // to be known before it’s recorded
  await followMergedCommit(previousSHA);
  trackDeployingEntry(entry);

  await callMergeHooks(postType, hookArgs, companionHookArgs);
};

/**
 * Publish the given unpublished entry by merging the corresponding pull request. The entry is then
 * moved from the unpublished entry list to the regular entry list. The merge can take minutes when
 * the Git service waits for a pipeline, long enough for the user to leave and come back to the
 * entry, so publishing it again meanwhile joins the merge in progress rather than starting another:
 * the hooks would otherwise fire twice, and so would everything after the merge.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Promise<void>}
 */
export const publishWorkflowEntry = async (entry) => {
  const { branch } = entry.workflow.pullRequest;

  return shareInFlight(pendingPublishes, branch, () => {
    const promise = mergeWorkflowEntry(entry).finally(() => {
      publishingBranches.current = publishingBranches.current.filter((b) => b !== branch);
    });

    publishingBranches.current = [...publishingBranches.current, branch];

    return promise;
  });
};

/**
 * Publish the given entry as the user has reviewed it. The entry comes from the store, which a
 * reload may have brought a commit pushed since the editor or the confirmation dialog was opened;
 * that commit isn’t published unseen. See {@link checkReviewedHead}.
 * @param {UnpublishedEntry} entry Entry from the store.
 * @param {Entry | undefined} reviewed Version of the entry the user has reviewed, e.g. the one the
 * confirmation dialog was opened for, or the original entry of the draft being edited. An entry
 * without a pull request, or `undefined`, has the publish refused.
 * @returns {Promise<void>}
 */
export const publishReviewedEntry = async (entry, reviewed) => {
  checkReviewedHead(
    entry,
    /** @type {UnpublishedEntry | undefined} */ (reviewed)?.workflow?.pullRequest.headSHA,
  );

  return publishWorkflowEntry(entry);
};
