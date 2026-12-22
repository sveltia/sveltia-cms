import { callEventHooks } from '$lib/services/api/events';
import { getAdditions } from '$lib/services/app/additions';
import { getAssetBlob } from '$lib/services/assets/info';
import {
  getAssetMetadataFile,
  getAssetPathFromMetadataPath,
  isAssetMetadataPath,
} from '$lib/services/assets/metadata';
import {
  applyMergedAssetMetadata,
  getAssetMetadataChanges,
} from '$lib/services/assets/metadata-changes';
import { allAssets } from '$lib/services/assets/state';
import { backend } from '$lib/services/backends';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { createCommitMessage } from '$lib/services/backends/git/shared/commits';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { createFileList } from '$lib/services/backends/process';
import { toRepoChanges } from '$lib/services/backends/root-dir';
import { getCommitAuthor } from '$lib/services/backends/save';
import { allEntries, findEntryByPaths } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import { forgetDeployments } from '$lib/services/deployments';
import { refreshProductionSHA } from '$lib/services/deployments/resolve';
import { user } from '$lib/services/user/account.svelte';
import { shareInFlight } from '$lib/services/utils/cache';
import {
  allUnpublishedEntries,
  getDeletionSelection,
  getUnpublishedEntryByBranch,
  getUnpublishedEntryBySlug,
  publishingBranches,
} from '$lib/services/workflow';
import {
  getUsedAssetPaths,
  mergeWorkflowAssets,
  publishWorkflowAssets,
  removeWorkflowAssetsAt,
} from '$lib/services/workflow/assets';
import { getBranchName } from '$lib/services/workflow/branch';
import { removeByBranch, upsertByBranch } from '$lib/services/workflow/branch-list';
import { trackDeployingEntry } from '$lib/services/workflow/deploy';
import { createUnpublishedEntryProps } from '$lib/services/workflow/entries';
import { parseForkBranchName } from '$lib/services/workflow/forks';
import { isEntryAlreadyPublished, openAuthoring } from '$lib/services/workflow/open-authoring';
import { isTakenBack } from '$lib/services/workflow/schedule';
import { checkReviewedHead, verifyMergeState } from '$lib/services/workflow/verify';

/**
 * @import {
 * Asset,
 * ChangeResults,
 * CompanionEntry,
 * Entry,
 * FileChange,
 * CommitOptions,
 * CommitResults,
 * InternalCollection,
 * InternalCollectionFile,
 * RepositoryFileInfo,
 * UnpublishedEntry,
 * WorkflowBackendService,
 * WorkflowFile,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Get the backend’s Editorial Workflow implementation.
 * @returns {WorkflowBackendService} Implementation.
 * @throws {Error} When the current backend doesn’t support Editorial Workflow.
 */
export const getWorkflowService = () => {
  const workflow = backend.current?.workflow;

  if (!workflow) {
    throw new Error('Editorial Workflow is not supported by the current backend');
  }

  return workflow;
};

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
 * Find the pull request an entry’s changes belong to, and the branch they go to. The branch name is
 * derived from the slug, so looking the pull request up by branch alone would miss it after the
 * slug has been edited and start a second pull request for the same entry. The branch the entry
 * already carries is used when there is one, and kept even though it no longer matches the slug:
 * only the collection name is read back from it.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.slug Entry slug used for the workflow branch name.
 * @param {Entry} [args.entry] Entry being saved or deleted, as it stands before the changes.
 * @returns {{ existingEntry: UnpublishedEntry | undefined, branch: string }} Unpublished entry the
 * changes belong to, if the entry is already under review, and the branch to commit them to.
 * @throws {Error} When the entry comes from a contributor’s pull request that is no longer open.
 */
export const resolveWorkflowBranch = ({ collectionName, slug, entry }) => {
  const currentBranch = /** @type {UnpublishedEntry | undefined} */ (entry)?.workflow?.pullRequest
    .branch;

  const currentEntry = currentBranch ? getUnpublishedEntryByBranch(currentBranch) : undefined;

  // A contributor’s pull request that has been merged or closed since the editor was opened leaves
  // nothing to save to. Their changes must not go into a pull request of the maintainers’ own, nor
  // straight to the configured branch, without anyone meaning to put them there
  if (currentBranch && !currentEntry && parseForkBranchName(currentBranch)) {
    throw createLocalizedError('The pull request is no longer open.', 'workflow.fork_entry_gone');
  }

  const existingEntry = currentEntry ?? getUnpublishedEntryBySlug({ collectionName, slug, entry });

  const branch =
    existingEntry?.workflow.pullRequest.branch ?? getBranchName({ collectionName, slug });

  return { existingEntry, branch };
};

/**
 * Get the paths the entry occupied before its pull request. Once recorded, they are the published
 * ones, so an existing pull request keeps them; an empty list means nothing has been recorded yet.
 * @param {UnpublishedEntry | undefined} existingEntry Unpublished entry the changes belong to.
 * @param {string[]} paths Paths to record when there are none yet.
 * @returns {string[]} Previous paths.
 */
export const getPreviousPaths = (existingEntry, paths) =>
  existingEntry?.workflow.previousPaths?.length ? existingEntry.workflow.previousPaths : paths;

/**
 * Bring the files of the given pull request in line with the given commit made to its branch, so
 * they describe the branch at its new head until the pull request is read again. Publishing checks
 * the files the CMS writes along with an entry against their text, and the assets it moves against
 * their Git object ID, so publishing right after a save would otherwise be refused, or compared
 * with the branch as it stood before.
 * @param {WorkflowFile[]} files Files of the pull request before the commit.
 * @param {FileChange[]} changes Changes committed.
 * @param {CommitResults} commit Commit results.
 * @returns {WorkflowFile[]} Files.
 */
export const applyCommitToFiles = (files, changes, commit) => {
  /** @type {Map<string, WorkflowFile>} */
  const fileMap = new Map(files.map((file) => [file.path, file]));

  /**
   * Record the given file as deleted.
   * @param {string} path File path.
   */
  const remove = (path) => {
    fileMap.set(path, { path, sha: '', size: 0, deleted: true });
  };

  changes.forEach(({ action, path, previousPath, data }) => {
    // A file moved without its data, on a backend that doesn’t need the bytes, keeps its size if
    // the branch already had it
    const previousSize = previousPath ? fileMap.get(previousPath)?.size : undefined;

    if (previousPath) {
      remove(previousPath);
    }

    if (action === 'delete') {
      remove(path);

      return;
    }

    const text = typeof data === 'string' ? data : undefined;

    fileMap.set(path, {
      path,
      sha: commit.files[path]?.sha ?? '',
      size: typeof data === 'string' ? new Blob([data]).size : (data?.size ?? previousSize ?? 0),
      text,
      deleted: false,
    });
  });

  return [...fileMap.values()];
};

/**
 * Get the workflow branch of the given unpublished entry.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {string} Branch name.
 */
const getEntryBranch = (entry) => entry.workflow.pullRequest.branch;

/**
 * Replace or append the given unpublished entry in the {@link allUnpublishedEntries} store, keyed
 * by the workflow branch name. An existing entry is replaced in place, so a status change doesn’t
 * make the entry jump to the end of the list on the Editorial Workflow page.
 * @param {UnpublishedEntry} entry Unpublished entry.
 */
export const upsertUnpublishedEntry = (entry) => {
  allUnpublishedEntries.current = upsertByBranch(
    allUnpublishedEntries.current,
    entry,
    getEntryBranch,
  );
};

/**
 * Remove the unpublished entry associated with the given workflow branch from the store.
 * @param {string} branch Branch name.
 */
export const removeUnpublishedEntry = (branch) => {
  allUnpublishedEntries.current = removeByBranch(
    allUnpublishedEntries.current,
    branch,
    getEntryBranch,
  );
};

/**
 * Attach the given pull request to the entry, and add the resulting unpublished entry to the
 * {@link allUnpublishedEntries} store or replace the one already there.
 * @param {Entry} entry Entry the pull request holds.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {string[]} args.previousPaths Paths the entry occupied before the pull request.
 * @param {CompanionEntry[]} args.companions New entries of other collections in the pull request.
 * @returns {UnpublishedEntry} Unpublished entry.
 */
export const storeUnpublishedEntry = (
  entry,
  { pullRequest, collectionName, fileName, previousPaths, companions },
) => {
  /** @type {UnpublishedEntry} */
  const unpublishedEntry = {
    ...entry,
    workflow: createUnpublishedEntryProps({
      pullRequest,
      collectionName,
      fileName,
      previousPaths,
      companions,
    }),
  };

  upsertUnpublishedEntry(unpublishedEntry);

  return unpublishedEntry;
};

/**
 * Remove the entry of the given merged or closed pull request from the
 * {@link allUnpublishedEntries} store, settle the assets committed to its branch, and forget the
 * deployments of its head commit.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {(branch: string) => void} settleAssets Function to publish or remove the assets committed
 * to the branch: {@link publishWorkflowAssets} or `removeWorkflowAssets()`.
 */
export const clearUnpublishedEntry = (pullRequest, settleAssets) => {
  removeUnpublishedEntry(pullRequest.branch);
  settleAssets(pullRequest.branch);
  forgetDeployments([pullRequest.headSHA]);
};

/**
 * Remove the assets at the given paths from the asset list, as the merge of a pull request has
 * removed the files from the configured branch: the assets stored with an entry that the pull
 * request deletes, or moves to another folder along with the entry. An asset that another pull
 * request has committed to the same path stays, but no longer has a published version to restore
 * if that pull request is discarded.
 * @param {Set<string>} paths File paths.
 */
const removePublishedAssets = (paths) => {
  if (!paths.size) {
    return;
  }

  allAssets.current = allAssets.current.flatMap((asset) => {
    if (!paths.has(asset.path)) {
      return [asset];
    }

    if (!asset.workflow) {
      return [];
    }

    return [{ ...asset, workflow: { branch: asset.workflow.branch } }];
  });
};

/**
 * Move the given entry, whose pull request has been merged, from the unpublished entry list to the
 * regular entry list, along with its assets.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {object} [options] Options.
 * @param {boolean} [options.deletion] Whether the merge was a removal, which takes the entry off
 * the configured branch rather than putting a new version on it.
 * @param {Map<string, Entry>} [options.cascadedEntries] Entries the removal rewrote, keyed by ID,
 * to replace in the store.
 * @param {Set<string>} [options.removedPaths] Paths of the files the merge removed from the
 * configured branch, deleted or moved elsewhere, whose assets are taken off the asset list.
 */
const settlePublishedEntry = (
  entry,
  { deletion = false, cascadedEntries = new Map(), removedPaths = new Set() } = {},
) => {
  const { workflow, ...publishedEntry } = entry;
  // The new entries that rode along in the pull request are published with the entry
  const companionEntries = deletion ? [] : (workflow.companions ?? []).map(({ entry: e }) => e);

  // Include the pre-rename paths, so the entry that the pull request renamed is replaced rather
  // than left behind as a duplicate
  const paths = new Set(
    [publishedEntry, ...companionEntries].flatMap((e) =>
      getEntryPaths(e, { includePrevious: true }),
    ),
  );

  const remaining = allEntries.current
    .filter((e) => !Object.values(e.locales).some(({ path }) => paths.has(path)))
    .map((e) => cascadedEntries.get(e.id) ?? e);

  allEntries.current = deletion ? remaining : [...remaining, publishedEntry, ...companionEntries];

  clearUnpublishedEntry(workflow.pullRequest, publishWorkflowAssets);
  removePublishedAssets(removedPaths);
};

/**
 * Add the given new entries to the ones an earlier save has committed to the pull request, which
 * are still on the branch. An entry committed again replaces its earlier version.
 * @param {CompanionEntry[]} existing Entries already in the pull request.
 * @param {CompanionEntry[]} added Entries committed now.
 * @returns {CompanionEntry[]} Entries.
 */
const mergeCompanions = (existing, added) => {
  const addedPaths = new Set(added.flatMap(({ entry }) => getEntryPaths(entry)));

  return [
    ...existing.filter(({ entry }) => !getEntryPaths(entry).some((path) => addedPaths.has(path))),
    ...added,
  ];
};

/**
 * Get the published version of the asset at the given path: the asset itself, or the one an asset
 * committed to a workflow branch shadows.
 * @param {string} path Asset path.
 * @returns {Asset | undefined} Asset, or `undefined` if the configured branch has none there.
 */
const getPublishedAsset = (path) => {
  const asset = allAssets.current.find((a) => a.path === path);

  return asset?.workflow ? asset.workflow.replacedAsset : asset;
};

/**
 * Get the change that puts the given file of a pull request back the way it is on the configured
 * branch: a file it has added is removed, one it has changed or removed gets the content the
 * configured branch has.
 * @param {WorkflowFile} file File to put back.
 * @param {string} slug Slug of the entry, for the commit message.
 * @param {ReturnType<typeof resolveCacheDB>} cacheDB File cache database.
 * @returns {Promise<FileChange>} Change.
 * @throws {Error} When the content of the file on the configured branch isn’t known.
 */
export const getFileRevertChange = async ({ path, deleted }, slug, cacheDB) => {
  const cache = /** @type {RepositoryFileInfo | undefined} */ (await cacheDB?.get(path));
  const publishedAsset = getPublishedAsset(path);

  // The metadata of an asset is also known without the cache
  const text =
    cache?.text ??
    (isAssetMetadataPath(path)
      ? getAssetMetadataFile(getAssetPathFromMetadataPath(path))?.text
      : undefined);

  // A file removed by the pull request is on the configured branch, by definition
  if (!deleted && !cache && text === undefined && !publishedAsset && !findEntryByPaths([path])) {
    return { action: 'delete', slug, path };
  }

  const action = deleted ? 'create' : 'update';

  if (text !== undefined) {
    return { action, slug, path, data: text };
  }

  if (publishedAsset) {
    return /** @type {FileChange} */ ({
      action,
      slug,
      path,
      data: await getAssetBlob(publishedAsset),
    });
  }

  throw new Error(`The published version of ${path} could not be found.`);
};

/**
 * Get the changes that take off the workflow branch the assets an earlier save committed for the
 * given entry that it no longer uses, e.g. an image replaced with another upload while the entry
 * is still a draft. Nothing references them anymore, so they would be published for nothing, and
 * the publish check would refuse the pull request because of them. A file the pull request has
 * added is removed, and one it has changed gets the content the configured branch has. Only the
 * assets the entry or its companions used before the save are touched: a file committed to the
 * branch outside the CMS is left for the publish check to refuse.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.existingEntry Unpublished entry as it stood before the save.
 * @param {Entry} args.savingEntry Entry being saved.
 * @param {CompanionEntry[]} args.companions Entries of other collections in the pull request
 * after the save.
 * @param {FileChange[]} args.changes Changes being committed.
 * @param {string} args.slug Slug of the entry, for the commit message.
 * @returns {Promise<FileChange[]>} Changes to commit for the assets taken off the branch.
 * @see https://github.com/sveltia/sveltia-cms/issues/1162
 */
const getReplacedAssetChanges = async ({
  existingEntry,
  savingEntry,
  companions,
  changes,
  slug,
}) => {
  const changedPaths = new Set(
    changes.flatMap(({ path, previousPath }) => (previousPath ? [path, previousPath] : [path])),
  );

  const files = existingEntry.workflow.pullRequest.files.filter(
    ({ path, deleted }) => !deleted && !changedPaths.has(path),
  );

  const { assetFiles } = createFileList(files.map(({ path }) => toFileListItem(path)));

  const usedPaths = getUsedAssetPaths(
    existingEntry,
    existingEntry.workflow.companions ?? [],
    assetFiles.map(({ path }) => path),
  );

  const stillUsedPaths = getUsedAssetPaths(savingEntry, companions, [...usedPaths]);
  const cacheDB = resolveCacheDB();

  // Putting a file back is a bonus on top of the save, so one whose published version can’t be
  // read is left on the branch for the publish check to report, rather than failing the save
  const results = await Promise.all(
    files
      .filter(({ path }) => usedPaths.has(path) && !stillUsedPaths.has(path))
      .map(async (file) => {
        try {
          return await getFileRevertChange(file, slug, cacheDB);
        } catch (ex) {
          // eslint-disable-next-line no-console
          console.error(ex);

          return undefined;
        }
      }),
  );

  return /** @type {FileChange[]} */ (results.filter(Boolean));
};

/**
 * Save the given entry changes as a pull request instead of committing them directly to the
 * configured branch. The pull request and the workflow branch are created on the first save, and
 * updated on subsequent saves.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes Changes to be committed.
 * @param {Entry} args.savingEntry Entry being saved.
 * @param {Asset[]} [args.savingAssets] Assets to be saved along with the entry.
 * @param {CommitOptions} args.options Commit options.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {string} args.slug Entry slug used for the workflow branch name.
 * @param {Entry} [args.originalEntry] Entry being edited, before the changes.
 * @param {CompanionEntry[]} [args.companions] New entries of other collections created from a
 * Relation field of the entry, whose changes are among the ones to be committed.
 * @returns {Promise<ChangeResults>} Change results.
 */
export const saveWorkflowChanges = async ({
  changes,
  savingEntry,
  savingAssets = [],
  options,
  collectionName,
  fileName,
  slug,
  originalEntry,
  companions = [],
}) => {
  const workflow = getWorkflowService();
  // The message the user enters goes into the title of a new pull request as well as the commit
  const commitOptions = await promptCommitMessage(changes, options);

  const { existingEntry, branch } = resolveWorkflowBranch({
    collectionName,
    slug,
    entry: originalEntry,
  });

  const allCompanions = mergeCompanions(existingEntry?.workflow.companions ?? [], companions);

  // The assets the draft no longer uses go along with the changes, but not into the commit message
  // or the title, which describe what the user has done
  const replacedAssetChanges = existingEntry
    ? await getReplacedAssetChanges({
        existingEntry,
        savingEntry,
        companions: allCompanions,
        changes,
        slug,
      })
    : [];

  const branchFiles = existingEntry?.workflow.pullRequest.files;

  // The metadata files of the assets moved or taken off the branch go along with them, found where
  // they are on the branch. One left at the path of a new upload goes as well, but not one at the
  // path of an asset put back as published, which keeps its metadata
  const allChanges = [
    ...changes,
    ...replacedAssetChanges,
    ...getAssetMetadataChanges(changes, { branchFiles, clearOrphans: true }),
    ...getAssetMetadataChanges(replacedAssetChanges, { branchFiles }),
  ];

  const { commit, pullRequest } = await workflow.savePullRequest({
    changes: allChanges,
    options: commitOptions,
    branch,
    // The commit message the backend writes names the paths relative to the repository root, so
    // the title does as well
    title: createCommitMessage(toRepoChanges(changes), commitOptions),
    status: 'draft',
    pullRequest: existingEntry?.workflow.pullRequest,
  });

  const commitAuthor = getCommitAuthor();
  const { date: commitDate } = commit;

  // Remember where the entry lived before the pull request, so the entry list can still match it
  // with its published counterpart after the slug — and therefore the file path — has changed. Once
  // recorded, the paths are the published ones, so keep them on later saves. An empty list means
  // nothing has been recorded yet, which is not the same as having no previous location: a pull
  // request that hasn’t renamed anything still needs the paths captured when the slug is edited.
  const previousPaths = getPreviousPaths(
    existingEntry,
    originalEntry ? getEntryPaths(originalEntry) : [],
  );

  // The assets are committed to the workflow branch only, but add them to the regular asset list
  // right away, so the image attached to the entry can be previewed before it’s published
  const savedAssets = savingAssets.map((asset) => ({
    ...asset,
    sha: commit.files[asset.path]?.sha ?? asset.sha,
    commitAuthor,
    commitDate,
    workflow: { branch },
  }));

  const unpublishedEntry = storeUnpublishedEntry(
    {
      ...savingEntry,
      // Reuse the existing ID so the editor doesn’t lose track of the entry after a save
      id: existingEntry?.id ?? savingEntry.id,
      commitAuthor,
      commitDate,
    },
    {
      // The backend returns the existing pull request as is when there already is one, so the head
      // commit it carries is the one from before this save. Point it at the new commit, so the
      // deploy preview lookup doesn’t keep reporting the previous build until the next full load
      pullRequest: {
        ...pullRequest,
        headSHA: commit.sha,
        files: applyCommitToFiles(pullRequest.files, allChanges, commit),
      },
      collectionName,
      fileName,
      previousPaths,
      companions: allCompanions,
    },
  );

  removeWorkflowAssetsAt(branch, new Set(replacedAssetChanges.map(({ path }) => path)));
  mergeWorkflowAssets(savedAssets);
  // A publish scheduled with Sveltia CMS Additions is pinned to the commit it was checked at, so it
  // follows the entry to the new one, once checked again. Not awaited, as the save is done
  getAdditions()?.renewEntrySchedule(unpublishedEntry);

  return {
    commit: { ...commit, author: commitAuthor },
    savedEntries: [unpublishedEntry],
    savedAssets,
  };
};

/**
 * Approve the given pull request on behalf of the signed-in user, or withdraw their approval.
 * Moving an entry to the ready stage is the CMS’s way of approving it, so the approval is recorded
 * on the Git service too, where a branch protection rule may require one before the pull request
 * can be merged; moving it back withdraws the approval, so it can’t be merged there on the strength
 * of it. The Git services don’t let anyone approve their own pull request, and an Open Authoring
 * contributor’s approval doesn’t count, so neither is attempted. Nor is a pull request a
 * contributor opened from their fork approved: the CMS has only shown the entry, not whatever else
 * their branch holds, so the approval is left to the review on the Git service. The review is a
 * bonus on top of the status change, which has already been made, so a failure is only logged: the
 * user may not be allowed to review, or to dismiss a review on GitHub.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {boolean} approved Whether to approve the pull request rather than withdraw the approval.
 */
export const reviewPullRequest = async (pullRequest, approved) => {
  const { number, author } = pullRequest;

  if (
    openAuthoring.current ||
    pullRequest.fork ||
    number === undefined ||
    (!!author?.login && author.login === user.account?.login)
  ) {
    return;
  }

  const workflow = getWorkflowService();

  try {
    await (approved ? workflow.approve(pullRequest) : workflow.withdrawApproval(pullRequest));
  } catch (/** @type {any} */ ex) {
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
 * @returns {Promise<UnpublishedEntry>} Updated entry.
 */
export const updateWorkflowStatus = async (entry, status) => {
  const workflow = getWorkflowService();
  const { pullRequest, status: prevStatus } = entry.workflow;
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
    await reviewPullRequest(newPullRequest, true);
  } else if (prevStatus === 'pending_publish' && editable.includes(status)) {
    await reviewPullRequest(newPullRequest, false);
  }

  return updatedEntry;
};

/**
 * Publishes in flight, keyed by workflow branch. See {@link publishWorkflowEntry}.
 * @type {Map<string, Promise<void>>}
 */
const pendingPublishes = new Map();

/**
 * Merge the pull request of the given unpublished entry, and move the entry from the unpublished
 * entry list to the regular entry list once it has.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Promise<void>}
 * @throws {Error} When the pull request comes from a contributor’s fork.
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

  // A contributor’s pull request is merged on the Git service, where the maintainer can review the
  // whole of it, including any changes the CMS doesn’t show; see `getPublishAction()`
  if (pullRequest.fork) {
    throw new Error('A pull request from a fork cannot be published from the CMS.');
  }

  // The board shows the entry, but the merge takes the whole pull request as its branch stands. So
  // the pull request is read afresh and checked against what has been shown before anything else
  // happens; the merge is then pinned to the commit that was checked
  const mergeState = await workflow.fetchMergeState(pullRequest);

  await verifyMergeState(entry, mergeState, workflow.fetchUnchangedPaths);

  if (hookArgs) {
    await callEventHooks({ ...hookArgs, type: preType });
  }

  await Promise.all(companionHookArgs.map((args) => callEventHooks({ ...args, type: preType })));

  // An entry in the drafting stage is kept as a draft pull request, which the Git service refuses
  // to merge. It’s published from there with Preview Workflow or direct publishing, so it’s marked
  // ready first, which also takes the draft marker off the pull request. This is left until the
  // hooks have let the publish go ahead, so an entry isn’t marked ready for nothing
  if (status === 'draft') {
    ({ pullRequest } = (await updateWorkflowStatus(entry, 'pending_publish')).workflow);
  }

  await workflow.publish(pullRequest);
  // There’s nothing left to publish at a set time
  getAdditions()?.cancelEntrySchedule(entry);

  // A removal also rewrote the entries referencing the deleted one and the rest of the selection it
  // was deleted with, so the store is brought up to date with those as well, or they would show the
  // stale references until the next reload. The references are worked out again rather than
  // remembered from when the pull request was opened, because the entries may have been reloaded
  // since; this has to happen while the deleted entry is still in the store, as it’s what the
  // references are matched against
  /** @type {Map<string, Entry>} */
  const cascadedEntries = new Map(
    deletion && hookArgs
      ? planCascadeDelete({
          collection: hookArgs.collection,
          collectionFile: hookArgs.collectionFile,
          entries: getDeletionSelection(entry),
        }).targets.map(({ entry: target }) => [target.id, target])
      : [],
  );

  // The files the pull request removes or moves elsewhere are gone from the configured branch now,
  // which includes the assets stored with an entry that has been deleted or renamed. They’re still
  // on the asset list, as the pull request only added its own files there
  const removedPaths = new Set(
    mergeState.files.flatMap(({ status: fileStatus, path, previousPath }) =>
      fileStatus === 'removed'
        ? [path]
        : fileStatus === 'renamed' && previousPath
          ? [previousPath]
          : [],
    ),
  );

  settlePublishedEntry(entry, { deletion, cascadedEntries, removedPaths });
  applyMergedAssetMetadata(mergeState.files, pullRequest.files);
  // The merge put a new commit on the configured branch, so the production build to watch is a
  // different one now. The entry is listed as on its way until that build is done, so the head has
  // to be known before it’s recorded
  await refreshProductionSHA();
  trackDeployingEntry(entry);

  if (hookArgs) {
    await callEventHooks({ ...hookArgs, type: postType });
  }

  await Promise.all(companionHookArgs.map((args) => callEventHooks({ ...args, type: postType })));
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
