/*
 * The operations on change sets: a group of changes committed to a branch of its own, which is
 * reviewed and published as a whole with one pull request.
 */

import { unique } from '@sveltia/utils/array';
import { generateUUID } from '@sveltia/utils/crypto';

import { callEventHooks } from '$lib/services/api/events';
import { isInCmsFolder } from '$lib/services/assets/reserved';
import { backend } from '$lib/services/backends';
import { mergeLockedBranch } from '$lib/services/backends/branch-access';
import { changeSet, getBaseBranch, switchChangeSet } from '$lib/services/backends/branch-selection';
import { createDraftPullRequest } from '$lib/services/backends/git/shared/fork-requests';
import { createEntryChangedRefusal } from '$lib/services/backends/git/shared/publish-refusal';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfig } from '$lib/services/config';
import { getPublicRawConfig } from '$lib/services/config/init';
import { getPrivateConfigFile } from '$lib/services/config/private-path';
import { allEntries, allEntryFolders } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { getEntryEditorPath } from '$lib/services/contents/editor/route';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { isEntryTemplatePath } from '$lib/services/contents/templates';
import { getOrCreate, memoizeOnSources, shareInFlight } from '$lib/services/utils/cache';
import { getChangedPaths } from '$lib/services/utils/file-changes';
import { canMergePullRequest } from '$lib/services/workflow';
import { getChangeSetBranchName, truncateSlugBytes } from '$lib/services/workflow/branch';
import { upsertByBranch } from '$lib/services/workflow/branch-list';
import {
  changeSetRequests,
  findChangeSetRequest,
  getChangeSetName,
  hasChangeSetCommit,
  hasUnseenChanges,
  markHeadSeen,
  reviewedHead,
  saveChangeSetCommit,
  saveChangeSetName,
} from '$lib/services/workflow/change-set-state';
import { getPublishModeOptions, isWorkflowMode } from '$lib/services/workflow/config';
import { OPEN_AUTHORING_STAGES, WORKFLOW_STAGES } from '$lib/services/workflow/constants';
import {
  getAssetCollectionNames,
  isExternalReviewCollection,
} from '$lib/services/workflow/external-review';
import { reloadUnpublishedEntries } from '$lib/services/workflow/load';
import { assertListedFiles, assertMergeable } from '$lib/services/workflow/merge-rules';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import {
  assertCommittedOnHead,
  recheckPullRequest,
  runPrePublishHook,
} from '$lib/services/workflow/publish-update';
import { getWorkflowService } from '$lib/services/workflow/service';
import { getWorkflowStages, resolveStage } from '$lib/services/workflow/stages';
import { reviewPullRequest } from '$lib/services/workflow/status';
import { applyCommitToFiles } from '$lib/services/workflow/unpublished-store';
import { classifyPath } from '$lib/services/workflow/verify';

/**
 * @import {
 * CommitResults,
 * Entry,
 * FileChange,
 * EntryFolderInfo,
 * InternalCollection,
 * WorkflowFile,
 * WorkflowMergeState,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Requests to open the pull request of a change set in flight, keyed by branch.
 * @type {Map<string, Promise<void>>}
 */
const pendingRequests = new Map();
/**
 * Publishes of change sets in flight, keyed by branch.
 * @type {Map<string, Promise<void>>}
 */
const pendingPublishes = new Map();
/**
 * Most bytes of the name in a change set ID, which leaves room in the branch name for the root
 * directory and the base branch.
 */
const MAX_ID_SLUG_BYTES = 150;
/**
 * Most characters of the name kept as the title of the pull request, which hosts limit to about
 * 255.
 */
const MAX_NAME_LENGTH = 200;

/**
 * Get the ID of a new change set with the given name: its letters and digits, followed by a random
 * suffix to tell sets of the same name apart. The suffix has six digits, as one of four stands for
 * a set created by an earlier version, see `getChangeSetBranchName()`.
 * @param {string} name Name.
 * @returns {string} ID.
 */
export const createChangeSetId = (name) => {
  const slug = name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-');

  // Cut by code point, as a letter can take two code units, and then by bytes, which is what the
  // length of a branch name is limited by
  const trimmed = truncateSlugBytes([...slug].slice(0, 60).join(''), MAX_ID_SLUG_BYTES).replace(
    /^[-\p{M}]+|-+$/gu,
    '',
  );

  return `${trimmed || 'changes'}-${generateUUID().slice(0, 6)}`;
};

/**
 * Create a change set and open it.
 * @param {string} name Name, which becomes the title of its pull request.
 * @returns {Promise<void>}
 */
export const createChangeSet = async (name) => {
  const id = createChangeSetId(name);
  const branch = getChangeSetBranchName(id);

  await getWorkflowService().createBranch(branch);
  saveChangeSetName(branch, [...name.trim()].slice(0, MAX_NAME_LENGTH).join(''));
  switchChangeSet(id);
};

/**
 * Bring the pull request of the change set being worked on up to date after a commit to its
 * branch, opening it after the first one. An Open Authoring contributor’s set has none until it’s
 * handed over for review, like the drafts of their entries, so it’s recorded as a draft instead.
 * @param {CommitResults} commit Commit results.
 * @param {object} [options] Options.
 * @param {string} [options.previousHead] Head the commit was made on top of, if it’s known that
 * nothing came in between.
 * @returns {Promise<void>}
 */
export const syncChangeSetRequest = async (commit, { previousHead } = {}) => {
  const { branch } = changeSet.current ?? {};

  if (!branch) {
    return;
  }

  saveChangeSetCommit(branch);

  // The commit is only taken as seen when made on top of what has been seen, as it would otherwise
  // take along the commits made elsewhere under it
  if (previousHead && (reviewedHead.current ?? previousHead) === previousHead) {
    markHeadSeen(commit.sha);
  }

  try {
    await shareInFlight(pendingRequests, branch, async () => {
      if (!findChangeSetRequest(branch)) {
        const title = getChangeSetName(branch);

        const request = openAuthoring.current
          ? createDraftPullRequest({ commit, branch, title })
          : await getWorkflowService().openRequest({ branch, title });

        changeSetRequests.current = upsertByBranch(
          changeSetRequests.current,
          { ...request, headSHA: commit.sha },
          (r) => r.branch,
        );
      }
    });
  } finally {
    // Reading the list also finds a request opened elsewhere, which fails opening another one
    await reloadUnpublishedEntries({ fresh: true });
  }
};

/**
 * Get the collection of a file in a change set. Collections sharing a folder are told apart by
 * their filters, which takes the entry.
 * @param {string} path File path.
 * @param {Entry} [entry] Entry of the file, if loaded.
 * @returns {{ folder: EntryFolderInfo, collection: InternalCollection }[]} The collection the entry
 * belongs to, or every collection it may belong to when that can’t be told, e.g. for a deleted
 * file.
 */
const getFileCollections = (path, entry) => {
  const candidates = getEntryFoldersByPath(path).flatMap((folder) => {
    const collection = getCollection(folder.collectionName);

    return collection ? [{ folder, collection }] : [];
  });

  const matched = entry
    ? candidates.find(({ collection }) => matchesCollectionFilter(collection, entry))
    : undefined;

  return matched ? [matched] : candidates;
};

/**
 * Entries by path, and the collections each change set changes, keyed by its file list, which is
 * replaced when the set changes. Both start over once the entries or the collections are loaded
 * again: a set can change many files of a site with many entries, and the review screen asks for
 * the collections several times.
 */
const getChangedCollectionCache = memoizeOnSources(
  () => [allEntries.current, allEntryFolders.current],
  (entries) => ({
    entryMap: new Map(
      entries.flatMap((entry) => getEntryPaths(entry).map((path) => [path, entry])),
    ),
    /** @type {WeakMap<WorkflowFile[], InternalCollection[]>} */
    collections: new WeakMap(),
  }),
);

/**
 * Get the collections a change set changes, including those a file is renamed from.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {InternalCollection[]} Collections.
 */
const getChangedCollections = (request) => {
  const { entryMap, collections } = getChangedCollectionCache();

  return getOrCreate(collections, request.files, () =>
    unique(
      getChangedPaths(request.files).flatMap((path) =>
        getFileCollections(path, entryMap.get(path)).map(({ collection }) => collection),
      ),
    ),
  );
};

/**
 * Get the externally reviewed collections whose media folders a change set changes files in. The
 * folders are matched by path, as a file the set deletes is no longer on the asset list.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {InternalCollection[]} Collections.
 */
const getExternalAssetCollections = (request) =>
  unique(
    getChangedPaths(request.files)
      .flatMap(getAssetCollectionNames)
      .map((name) => (name ? getCollection(name) : undefined))
      .filter((collection) => !!collection)
      .filter(isExternalReviewCollection),
  );

/**
 * Get the review stages of a change set: those of the site-level publish mode, and of every
 * collection under review it changes, including one whose assets are reviewed externally. An Open
 * Authoring contributor only gets the stages open to them.
 * @param {WorkflowPullRequest} [request] Pull request.
 * @returns {WorkflowStatus[]} Stages.
 */
export const getChangeSetStages = (request) => {
  if (openAuthoring.current) {
    return OPEN_AUTHORING_STAGES;
  }

  const stages = new Set([
    ...getWorkflowStages(undefined),
    ...(request
      ? [...getChangedCollections(request), ...getExternalAssetCollections(request)]
      : []
    ).flatMap((collection) => {
      const options = getPublishModeOptions({ cmsConfig: cmsConfig.current, collection });

      return isWorkflowMode(options.type) ? options.stages : [];
    }),
  ]);

  return WORKFLOW_STAGES.filter((stage) => stages.has(stage));
};

/**
 * Get the stage a change set is in.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {WorkflowStatus} Stage.
 */
export const getChangeSetStage = (request) =>
  resolveStage(request.status, getChangeSetStages(request));

/**
 * Check whether a change set is reviewed externally: the site is, or any collection whose entries
 * or assets it changes.
 * @param {WorkflowPullRequest} [request] Pull request, if there is one.
 * @returns {boolean} Result.
 */
export const isChangeSetReviewedExternally = (request) =>
  [undefined, ...(request ? getChangedCollections(request) : [])].some(
    isExternalReviewCollection,
  ) ||
  (!!request && getExternalAssetCollections(request).length > 0);

/**
 * Check whether to link to the pull request of a change set on the Git service in place of the
 * Publish control: it’s reviewed externally, and has left the drafting stage.
 * @param {WorkflowPullRequest} [request] Pull request, if there is one.
 * @returns {boolean} Result.
 */
export const canReviewChangeSetExternally = (request) =>
  !!request?.url &&
  !request.closed &&
  isChangeSetReviewedExternally(request) &&
  getChangeSetStage(request) !== 'draft';

/**
 * Check whether the signed-in user can publish a change set: it’s in the last stage, or the
 * `direct_publish` option lets it skip the review, and they can merge its pull request. An Open
 * Authoring contributor can’t, and neither can anyone when the set is reviewed externally.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {boolean} Result.
 */
export const canPublishChangeSet = (request) => {
  if (
    openAuthoring.current ||
    !canMergePullRequest(request) ||
    mergeLockedBranch.current ||
    isChangeSetReviewedExternally(request)
  ) {
    return false;
  }

  const collections = getChangedCollections(request);

  /**
   * Check whether the review can be skipped for the given collection, or for the site itself. A
   * collection that isn’t reviewed has nothing to skip.
   * @param {InternalCollection} [collection] Collection.
   * @returns {boolean} Result.
   */
  const canSkipReview = (collection) => {
    const options = getPublishModeOptions({ cmsConfig: cmsConfig.current, collection });

    return options.directPublish || (!!collection && !isWorkflowMode(options.type));
  };

  // A collection can leave publishing to someone else, and skipping the review takes the consent of
  // every collection changed
  return (
    collections.every((collection) => collection.publish !== false) &&
    (getChangeSetStage(request) === getChangeSetStages(request).at(-1) ||
      [undefined, ...collections].every(canSkipReview))
  );
};

/**
 * Check whether the signed-in user can discard a change set: they can merge its pull request, or
 * it’s theirs as an Open Authoring contributor, who can close their own pull request and delete the
 * branch in their fork.
 * @param {WorkflowPullRequest} [request] Pull request, if there is one.
 * @returns {boolean} Result.
 */
export const canDiscardChangeSet = (request) =>
  !request || openAuthoring.current || canMergePullRequest(request);

/**
 * Check that the user has seen the changes of a set before acting on them.
 * @param {WorkflowPullRequest} request Pull request.
 * @throws {Error} A `PUBLISH_REFUSED` error when the set has been committed to elsewhere.
 */
const assertSeen = (request) => {
  if (hasUnseenChanges(request)) {
    throw createEntryChangedRefusal();
  }
};

/**
 * Check that the pull request of a change set can be merged as the CMS has shown it: it goes to
 * the base branch from a branch of the configured repository, its branch points at the commit the
 * CMS has seen, and every file it changes is one the CMS has listed, a regular entry, asset or
 * entry template file outside the folder the CMS is served from.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @throws {Error} A `PUBLISH_REFUSED` error when the pull request can’t be merged.
 */
export const verifyChangeSet = (request, state) => {
  assertMergeable(request, state);

  // The private config file decides what counts as content once it’s on the base branch, so a set
  // can’t change it
  const privatePath = getPrivateConfigFile(getPublicRawConfig())?.path;

  /**
   * Check whether a set may not touch the file at the given path, whether it’s the file’s own or
   * the one it’s renamed from.
   * @param {string} path File path.
   * @returns {boolean} Result.
   */
  const isOffLimits = (path) =>
    // An entry template saved while the set is open is committed to its branch
    (!isEntryTemplatePath(path) &&
      !classifyPath(path.replace(/(^|\/)\.gitkeep$/, '$1placeholder.png'))) ||
    isInCmsFolder(path) ||
    path === privatePath;

  assertListedFiles(
    request,
    state,
    ({ path, previousPath }) =>
      isOffLimits(path) || (previousPath !== undefined && isOffLimits(previousPath)),
  );
};

/**
 * Move a change set to another stage.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {WorkflowStatus} status New stage.
 * @returns {Promise<WorkflowPullRequest>} Updated pull request.
 * @throws {Error} When the set can’t be moved, or, with a `PUBLISH_REFUSED` message, when it has
 * been committed to elsewhere, or it has moved to the ready stage but its pull request isn’t
 * approved; see {@link reviewPullRequest}.
 */
export const moveChangeSet = async (request, status) => {
  // Marking the set ready approves it
  if (status === 'pending_publish') {
    assertSeen(request);
  }

  const previous = getChangeSetStage(request);

  // A contributor’s set is listed by the message of its last commit until it has a pull request,
  // which is opened with the set’s name instead
  const current =
    openAuthoring.current && request.number === undefined
      ? { ...request, title: getChangeSetName(request.branch) }
      : request;

  const workflow = getWorkflowService();
  const updated = await workflow.updateStatus(current, status);
  const next = { ...current, ...updated, status, files: request.files };

  changeSetRequests.current = changeSetRequests.current.map((r) =>
    r.branch === request.branch ? next : r,
  );

  if (status === 'pending_publish') {
    // Pinned to the commit the user has seen, not whatever the backend reports now
    const seen = { ...next, headSHA: request.headSHA };

    await reviewPullRequest(seen, true, async () => {
      const state = await workflow.fetchMergeState(seen);

      assertSeen(request);
      verifyChangeSet(seen, state);
    });
  } else if (previous === 'pending_publish') {
    await reviewPullRequest(next, false);
  }

  return next;
};

/**
 * Get the event hook arguments for the entries a change set adds or changes, which the CMS has
 * loaded from its branch.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {Parameters<typeof runPrePublishHook>[0][]} Arguments, without the hook type.
 */
const getHookArgs = (request) => {
  const paths = new Set(request.files.filter((f) => !f.deleted).map(({ path }) => path));

  return allEntries.current.flatMap((entry) => {
    const path = getEntryPaths(entry).find((p) => paths.has(p));
    const match = path ? getFileCollections(path, entry)[0] : undefined;

    if (!match) {
      return [];
    }

    const { folder, collection } = match;

    return [
      /** @type {Parameters<typeof runPrePublishHook>[0]} */ ({
        entry,
        collection,
        collectionFile: getCollectionFile(collection, folder.fileName),
      }),
    ];
  });
};

/**
 * Commit the changes the `prePublish` hooks have made to the entries of a change set to its branch,
 * all in one commit, then check the pull request again. The commit is made like a save of the set,
 * except that no commit message is asked for, and it’s pinned to the head the user has seen.
 * @param {WorkflowPullRequest} request Pull request.
 * @param {NonNullable<Awaited<ReturnType<typeof runPrePublishHook>>>[]} updates Changed entries.
 * @returns {Promise<{ request: WorkflowPullRequest, savedEntries: Entry[] }>} Pull request at the
 * new head, and the entries as saved, in the order of the updates.
 * @throws {Error} When the commit fails, or the pull request can’t be merged afterwards.
 */
const commitChangeSetUpdates = async (request, updates) => {
  const workflow = getWorkflowService();
  const [{ updatedEntry, collection, collectionFile }] = updates;
  /** @type {FileChange[]} */
  let committedChanges = [];

  const { commit, savedEntries } = await saveChanges({
    changes: updates.flatMap(({ changes }) => changes),
    savingEntries: updates.map((update) => update.updatedEntry),
    options: {
      commitType: 'update',
      collection,
      entry: updatedEntry,
      fileName: collectionFile?.name,
      // Taken as asked for and left empty, so the user isn’t prompted
      userMessage: '',
    },
    /**
     * Commit to the branch of the set, on top of the head that has been checked.
     * @param {FileChange[]} changes Changes.
     * @param {import('$lib/types/private').CommitOptions} options Commit options.
     * @returns {Promise<CommitResults>} Commit results.
     */
    commit: async (changes, options) => {
      committedChanges = changes;

      const result = await workflow.savePullRequest({
        changes,
        options,
        branch: request.branch,
        title: request.title,
        status: request.status,
        pullRequest: request,
      });

      return result.commit;
    },
  });

  // Before the new head is taken as seen
  assertCommittedOnHead(commit, request.headSHA);

  const next = {
    ...request,
    headSHA: commit.sha,
    files: applyCommitToFiles(request.files, committedChanges, commit),
  };

  changeSetRequests.current = upsertByBranch(changeSetRequests.current, next, (r) => r.branch);
  markHeadSeen(commit.sha);

  await recheckPullRequest({
    workflow,
    pullRequest: next,
    status: next.status,
    previousHeadSHA: request.headSHA,
    /**
     * Check the change set at the new head.
     * @param {WorkflowMergeState} mergeState State of the pull request.
     */
    verify: (mergeState) => {
      assertSeen(next);
      verifyChangeSet(next, mergeState);
    },
  });

  return { request: next, savedEntries };
};

/**
 * Merge the pull request of the change set being worked on, then open the CMS on the base branch.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {Promise<void>}
 * @throws {Error} When the change set is reviewed externally, or can’t be merged.
 */
const mergeChangeSet = async (request) => {
  if (isChangeSetReviewedExternally(request)) {
    throw new Error('A change set reviewed externally cannot be published from the CMS.');
  }

  const workflow = getWorkflowService();
  const mergeState = await workflow.fetchMergeState(request);

  assertSeen(request);
  verifyChangeSet(request, mergeState);

  let hookArgs = getHookArgs(request);
  let current = request;
  const results = await Promise.all(hookArgs.map(runPrePublishHook));
  const updates = results.filter((update) => !!update);

  if (updates.length) {
    const { request: next, savedEntries } = await commitChangeSetUpdates(request, updates);

    const savedEntryMap = new Map(
      updates.map(({ originalEntry }, index) => [originalEntry, savedEntries[index]]),
    );

    current = next;
    hookArgs = hookArgs.map((args) => ({
      ...args,
      entry: savedEntryMap.get(args.entry) ?? args.entry,
    }));
  }

  // A draft pull request can’t be merged, which it is when published straight from the drafting
  // stage, so it’s moved on first, which approves it as well
  const target =
    current.status === 'draft' ? await moveChangeSet(current, 'pending_publish') : current;

  await workflow.publish(target);
  await Promise.all(hookArgs.map((args) => callEventHooks({ ...args, type: 'postPublish' })));
  switchChangeSet();
};

/**
 * Publish the change set being worked on. Publishing it again while the merge is still going joins
 * it, so the hooks don’t fire twice.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {Promise<void>}
 */
export const publishChangeSet = async (request) =>
  shareInFlight(pendingPublishes, request.branch, () => mergeChangeSet(request));

/**
 * Open the pull request of the change set being worked on if its branch holds commits without one,
 * which is left behind when opening it after a save has failed. An Open Authoring contributor’s set
 * is left as it is, as it gets one when handed over for review.
 * @returns {Promise<void>}
 */
export const recoverChangeSetRequest = async () => {
  const { branch } = changeSet.current ?? {};

  // A set without commits can differ from the base branch just by being behind it
  if (
    openAuthoring.current ||
    !branch ||
    !hasChangeSetCommit(branch) ||
    findChangeSetRequest(branch)
  ) {
    return;
  }

  const workflow = getWorkflowService();
  const { repository } = /** @type {Record<string, any>} */ (backend.current);

  const [head, baseHead] = await Promise.all([
    workflow.fetchBranchHead(branch),
    workflow.fetchBranchHead(/** @type {string} */ (getBaseBranch(repository))),
  ]);

  if (head && head !== baseHead) {
    // The commit found may not be the one made here, so it isn’t taken as seen
    await syncChangeSetRequest(/** @type {CommitResults} */ ({ sha: head }));
  }
};

/**
 * Close the pull request of the change set being worked on, if any, delete its branch, and open the
 * CMS on the base branch.
 * @returns {Promise<void>}
 */
export const discardChangeSet = async () => {
  const workflow = getWorkflowService();
  const { branch } = /** @type {{ branch: string }} */ (changeSet.current);
  const request = findChangeSetRequest(branch);

  await (request ? workflow.discard(request) : workflow.deleteBranch(branch));
  switchChangeSet();
};

/**
 * Split what the pull request of a change set changes into the entries, listed by title with a link
 * to the editor, and the other files.
 * @param {WorkflowFile[]} files Files of the pull request.
 * @param {Entry[]} branchEntries Entries on the branch of the set.
 * @returns {{ entries: { key: string, label: string, path: string }[], others: WorkflowFile[] }}
 * Changes.
 */
export const getChangeSetContents = (files, branchEntries) => {
  const paths = new Set(files.map(({ path }) => path));
  /** @type {Set<string>} */
  const entryPaths = new Set();

  const entries = branchEntries.flatMap((entry) => {
    const own = getEntryPaths(entry).filter((path) => paths.has(path));
    const match = own.length ? getFileCollections(own[0], entry)[0] : undefined;

    if (!match) {
      return [];
    }

    const { folder, collection } = match;

    own.forEach((path) => entryPaths.add(path));

    return [
      {
        key: entry.id,
        label: getEntrySummary(collection, entry),
        path: getEntryEditorPath(folder.collectionName, folder.fileName ?? entry.subPath),
      },
    ];
  });

  // A renamed file is listed even as part of an entry, as its old path is taken off the site
  return {
    entries,
    others: files.filter(({ path, previousPath }) => !!previousPath || !entryPaths.has(path)),
  };
};
