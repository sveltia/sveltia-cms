import { callEventHooks } from '$lib/services/api/events';
import { getAdditions } from '$lib/services/app/additions';
import { applyMergedAssetMetadata } from '$lib/services/assets/metadata-changes';
import { getDeletionGroup } from '$lib/services/backends/git/shared/pull-requests';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { productionSHA } from '$lib/services/deployments';
import { followMergedCommit } from '$lib/services/deployments/resolve';
import { shareInFlight } from '$lib/services/utils/cache';
import { publishingBranches } from '$lib/services/workflow';
import { getDeletionTargets } from '$lib/services/workflow/deletion-targets';
import { trackDeployingEntry } from '$lib/services/workflow/deploy';
import { isReviewedExternally } from '$lib/services/workflow/external-review';
import { checkReviewedHead, verifyMergeState } from '$lib/services/workflow/merge-checks';
import {
  assertCommittedOnHead,
  recheckPullRequest,
  runPrePublishHook,
} from '$lib/services/workflow/publish-update';
import { buildRenameChanges } from '$lib/services/workflow/rename-changes';
import { commitWorkflowChanges, updateRewrittenCompanions } from '$lib/services/workflow/save';
import { getWorkflowService } from '$lib/services/workflow/service';
import { updateWorkflowStatus } from '$lib/services/workflow/status';
import {
  settlePublishedEntry,
  upsertUnpublishedEntry,
} from '$lib/services/workflow/unpublished-store';
import { verifyShownEntry } from '$lib/services/workflow/verify-entry';

/**
 * @import {
 * Entry,
 * FileChange,
 * InternalCollection,
 * InternalCollectionFile,
 * UnpublishedEntry,
 * WorkflowBackendService,
 * WorkflowMergeState,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 * @import { EntryUpdate } from '$lib/services/workflow/publish-update';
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
    collectionFile: getCollectionFile(collection, fileName),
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
 * @type {Map<string, Promise<UnpublishedEntry>>}
 */
const pendingPublishes = new Map();

/**
 * Check that the pull request of the given unpublished entry can be merged from the CMS, and that
 * it holds what the user has been shown.
 * @param {WorkflowBackendService} workflow Workflow service.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {ReturnType<typeof verifyShownEntry>} State of the pull request as read right before the
 * merge.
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
 * Call the `prePublish` hooks for the entry being merged, then for the new entries that ride along
 * in its pull request. A removal publishes nothing, so it has the `preUnpublish` hooks called
 * instead, which don’t change anything.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {ReturnType<typeof getEventHookArgs>} hookArgs Arguments for the entry, if its collection
 * is still configured.
 * @param {ReturnType<typeof getCompanionHookArgs>} companionHookArgs Arguments for each entry
 * riding along.
 * @returns {Promise<{ mainUpdate?: EntryUpdate, companionUpdates: EntryUpdate[] }>} What the hooks
 * have changed.
 * @throws {Error} When a hook throws.
 */
const callPreMergeHooks = async (entry, hookArgs, companionHookArgs) => {
  if (entry.workflow.status === 'pending_deletion') {
    await callMergeHooks('preUnpublish', hookArgs, companionHookArgs);

    return { companionUpdates: [] };
  }

  const mainUpdate = hookArgs ? await runPrePublishHook(hookArgs) : undefined;
  const companionUpdates = await Promise.all(companionHookArgs.map(runPrePublishHook));

  return { mainUpdate, companionUpdates: companionUpdates.filter((update) => !!update) };
};

/**
 * Commit what has to change on the branch before the merge, all in one commit: whatever the
 * `prePublish` hooks have changed, and the outdated rewrites of other entries. If a hook changes
 * the URL of the entry’s page, like a date in it, the links in other entries follow.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {ReturnType<typeof getEventHookArgs>} hookArgs Arguments for the entry, if its collection
 * is still configured.
 * @param {Awaited<ReturnType<typeof callPreMergeHooks>>} hookUpdates What the hooks have changed.
 * @param {FileChange[]} rewriteChanges Changes bringing the outdated rewrites up to date.
 * @returns {Promise<UnpublishedEntry>} Entry as committed, or the given entry if there’s nothing to
 * commit.
 * @throws {Error} When the commit fails, or it has landed on top of someone else’s.
 */
const commitPreMergeChanges = async (
  entry,
  hookArgs,
  { mainUpdate, companionUpdates },
  rewriteChanges,
) => {
  const updates = [...(mainUpdate ? [mainUpdate] : []), ...companionUpdates];

  if (!updates.length && !rewriteChanges.length) {
    return entry;
  }

  const { collectionName, fileName, pullRequest, companions = [] } = entry.workflow;

  const updatedEntries = new Map(
    updates.map(({ originalEntry, updatedEntry }) => [originalEntry, updatedEntry]),
  );

  const renamed = mainUpdate
    ? await buildRenameChanges({
        collection: mainUpdate.collection,
        collectionFile: mainUpdate.collectionFile,
        originalEntry: entry,
        savingEntry: mainUpdate.updatedEntry,
        changes: mainUpdate.changes,
        // The other entries the hooks have changed are written here
        pendingEntries: companionUpdates.map(({ updatedEntry }) => updatedEntry),
        // What it updates is what the branch is about to have
        branchChanges: rewriteChanges,
      })
    : undefined;

  const renameChanges = renamed?.changes ?? [];
  const renamedPaths = new Set(renameChanges.map(({ path }) => path));
  const savingEntry = mainUpdate?.updatedEntry ?? entry;

  // Unlike a save, this asks for no commit message, and leaves a scheduled publish alone, as the
  // merge that follows cancels it
  const { commit, unpublishedEntry } = await commitWorkflowChanges({
    changes: [
      ...updates.flatMap(({ changes }) => changes),
      ...rewriteChanges.filter(({ path }) => !renamedPaths.has(path)),
      ...renameChanges,
    ],
    savingEntry,
    options: {
      commitType: 'update',
      collection: hookArgs?.collection,
      entry: savingEntry,
      fileName,
      // The entry is about to go live, and a required check has to run for the new head
      skipCI: false,
    },
    collectionName,
    fileName,
    slug: entry.slug,
    existingEntry: entry,
    branch: pullRequest.branch,
    companions: updateRewrittenCompanions({
      collectionName,
      companions: companions.map((companion) => ({
        ...companion,
        entry: updatedEntries.get(companion.entry) ?? companion.entry,
      })),
      rewrittenEntries: renamed ? [...renamed.cascadeEntries, ...renamed.movedEntries] : [],
      revertedIds: renamed?.revertedIds ?? [],
    }),
    // Tells which references a removal takes out, so it has to stay on record
    deletionGroup: getDeletionGroup(pullRequest),
  });

  try {
    assertCommittedOnHead(commit, pullRequest.headSHA);
  } catch (ex) {
    // The entry goes back to the head it was loaded at, so the next reload notices that the branch
    // has moved, and brings in the commit made elsewhere for the user to see
    upsertUnpublishedEntry(entry);

    throw ex;
  }

  return unpublishedEntry;
};

/**
 * Mark the pull request of a draft entry ready for review, which the Git service requires before it
 * merges it.
 * @param {UnpublishedEntry} entry Unpublished entry in the drafting stage.
 * @returns {Promise<WorkflowPullRequest>} Updated pull request.
 */
const markPullRequestReady = async (entry) =>
  (await updateWorkflowStatus(entry, 'pending_publish', { skipReviewReload: true })).workflow
    .pullRequest;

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
 * store, as it’s what the references are matched against. The merge commit is what
 * changed them, so they’re dated now, which also tells that a copy of their files cached earlier
 * is outdated. An entry whose files the pull request hasn’t changed is left out: one opened by an
 * earlier version of the CMS doesn’t update the references made by editor components.
 * @param {UnpublishedEntry} entry Unpublished entry being removed.
 * @param {ReturnType<typeof getEventHookArgs>} hookArgs Collection of the entry, if it’s still
 * configured.
 * @param {WorkflowMergeState['files']} files Files of the pull request.
 * @returns {Map<string, Entry>} Entries keyed by ID.
 */
const getCascadedEntries = (entry, hookArgs, files) => {
  const commitDate = new Date();
  const changedPaths = new Set(files.map(({ path }) => path));

  return new Map(
    hookArgs
      ? getDeletionTargets(entry, hookArgs)
          .filter(({ entry: target }) => getEntryPaths(target).some((p) => changedPaths.has(p)))
          .map(({ entry: target }) => [target.id, { ...target, commitDate }])
      : [],
  );
};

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
 * Merge the pull request of the given unpublished entry, once the hooks have let that go ahead, and
 * move the entry from the unpublished entry list to the regular entry list.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Unpublished entry.
 * @param {WorkflowMergeState} args.mergeState State of the pull request as checked.
 * @param {ReturnType<typeof getEventHookArgs>} args.hookArgs Arguments for the entry, if its
 * collection is still configured.
 * @param {ReturnType<typeof getCompanionHookArgs>} args.companionHookArgs Arguments for each entry
 * riding along.
 * @returns {Promise<UnpublishedEntry>} The given entry.
 */
const completeMerge = async ({ entry, mergeState, hookArgs, companionHookArgs }) => {
  const { status } = entry.workflow;
  const deletion = status === 'pending_deletion';
  let { pullRequest } = entry.workflow;

  // An entry in the drafting stage is kept as a draft pull request, which the Git service refuses
  // to merge. It’s published from there with Preview Workflow or direct publishing, so it’s marked
  // ready first, which also takes the draft marker off the pull request. This is left until the
  // hooks have let the publish go ahead, so an entry isn’t marked ready for nothing
  if (status === 'draft') {
    pullRequest = await markPullRequestReady(entry);
  }

  const previousSHA = productionSHA.current;

  await mergePullRequest(getWorkflowService(), entry, pullRequest);

  // A removal also rewrote other entries, so the store is brought up to date with those as well, or
  // they would show the stale references until the next reload. The references are worked out again
  // rather than remembered from when the pull request was opened, because the entries may have been
  // reloaded since; this has to happen before the entry is settled, while it’s still in the store
  const cascadedEntries = getCascadedEntries(
    entry,
    deletion ? hookArgs : undefined,
    mergeState.files,
  );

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

  await callMergeHooks(deletion ? 'postUnpublish' : 'postPublish', hookArgs, companionHookArgs);

  return entry;
};

/**
 * Check the pull request of the given unpublished entry, call the hooks, commit what they have
 * changed along with the outdated rewrites of other entries, and merge it.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Promise<UnpublishedEntry>} Entry published, which holds any changes made by the
 * `prePublish` hooks.
 * @throws {Error} When the pull request comes from a contributor’s fork or is reviewed externally.
 * If the changes have been committed by then, the error has the entry holding them as its
 * `committedEntry`, as they stay on the branch.
 */
const mergeWorkflowEntry = async (entry) => {
  const workflow = getWorkflowService();
  const { status, pullRequest } = entry.workflow;
  const hookArgs = getEventHookArgs(entry);

  /**
   * Get the arguments for the entries riding along. A removal has taken any new entry off the
   * branch along with it; see `deleteWorkflowEntry()`.
   * @param {UnpublishedEntry} target Entry being merged.
   * @returns {ReturnType<typeof getCompanionHookArgs>} Arguments for each entry.
   */
  const getRidingHookArgs = (target) =>
    status === 'pending_deletion' ? [] : getCompanionHookArgs(target);

  const companionHookArgs = getRidingHookArgs(entry);
  const { mergeState, outdated } = await verifyWorkflowEntry(workflow, entry);

  // The hooks can still stop the publish, so nothing is committed before they have let it go ahead
  const committedEntry = await commitPreMergeChanges(
    entry,
    hookArgs,
    await callPreMergeHooks(entry, hookArgs, companionHookArgs),
    outdated?.changes ?? [],
  );

  if (committedEntry === entry) {
    return completeMerge({ entry, mergeState, hookArgs, companionHookArgs });
  }

  try {
    return await completeMerge({
      entry: committedEntry,
      // What has been committed is checked like the rest, and the merge is pinned to the new head
      mergeState: await recheckPullRequest({
        workflow,
        pullRequest: committedEntry.workflow.pullRequest,
        status,
        previousHeadSHA: pullRequest.headSHA,
        /**
         * Check the entry at the new head.
         * @param {WorkflowMergeState} state State of the pull request.
         * @returns {Promise<void>} Result.
         */
        verify: (state) => verifyMergeState(committedEntry, state, workflow.fetchUnchangedPaths),
      }),
      hookArgs: getEventHookArgs(committedEntry),
      companionHookArgs: getRidingHookArgs(committedEntry),
    });
  } catch (/** @type {any} */ ex) {
    // A publish scheduled for the entry is pinned to the commit before the one just made, and would
    // be refused, so it follows the entry like after a save. Not awaited
    getAdditions()?.renewEntrySchedule(committedEntry);
    ex.committedEntry = committedEntry;

    throw ex;
  }
};

/**
 * Publish the given unpublished entry by merging the corresponding pull request. The entry is then
 * moved from the unpublished entry list to the regular entry list. The merge can take minutes when
 * the Git service waits for a pipeline, long enough for the user to leave and come back to the
 * entry, so publishing it again meanwhile joins the merge in progress rather than starting another:
 * the hooks would otherwise fire twice, and so would everything after the merge.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Promise<UnpublishedEntry>} Entry published, which holds any changes made by the
 * `prePublish` hooks.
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
 * @returns {Promise<UnpublishedEntry>} Entry published. See {@link publishWorkflowEntry}.
 */
export const publishReviewedEntry = async (entry, reviewed) => {
  checkReviewedHead(
    entry,
    /** @type {UnpublishedEntry | undefined} */ (reviewed)?.workflow?.pullRequest.headSHA,
  );

  return publishWorkflowEntry(entry);
};
