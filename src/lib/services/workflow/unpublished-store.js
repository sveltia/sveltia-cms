import { allEntries } from '$lib/services/contents';
import { getCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { getEntryPaths, getOwnPreviousPaths } from '$lib/services/contents/entry/paths';
import { adoptIntegerSources } from '$lib/services/contents/file/integers';
import { arrayFileItems } from '$lib/services/contents/file/process';
import { setFileState } from '$lib/services/contents/file/state';
import { forgetDeployments } from '$lib/services/deployments';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { publishWorkflowAssets, removeMergedAwayAssets } from '$lib/services/workflow/asset-list';
import { removeByBranch, upsertByBranch } from '$lib/services/workflow/branch-list';
import { addWorkflow, removeWorkflow } from '$lib/services/workflow/companion-files';
import { createUnpublishedEntryProps } from '$lib/services/workflow/entries';

/**
 * @import {
 * CommitResults,
 * CompanionEntry,
 * CompanionFileVersion,
 * Entry,
 * FileChange,
 * UnpublishedEntry,
 * WorkflowFile,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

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
 * @param {CompanionFileVersion[]} [args.companionFiles] Versions of the companion files of the
 * entry the pull request holds.
 * @returns {UnpublishedEntry} Unpublished entry.
 */
export const storeUnpublishedEntry = (
  entry,
  { pullRequest, collectionName, fileName, previousPaths, companions, companionFiles },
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
      // The versions point at the head commit of the pull request, as the entry does
      companionFiles: companionFiles?.map((file) =>
        file.entry
          ? { ...file, entry: addWorkflow({ entry: file.entry, pullRequest, collectionName }) }
          : file,
      ),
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
 * Take over what was read from the branch of a pull request for the files of the given entry, which
 * are on the configured branch once it’s merged, so the next save starts from them.
 * @param {Entry} entry Published entry.
 * @returns {Entry} Entry without the record of the branch.
 */
const adoptBranchFiles = (entry) => {
  const { branchFileRecord, ...publishedEntry } = entry;

  if (!branchFileRecord) {
    return entry;
  }

  const { states, arrayItems, integerSources } = branchFileRecord;

  adoptIntegerSources(integerSources);

  getEntryPaths(publishedEntry).forEach((path) => {
    const state = states.get(path);

    if (state) {
      // The integers can have been read from another file of the branch
      setFileState(path, { ...state, ...(integerSources.size ? { integerSources } : {}) });
    }

    if (arrayItems.has(path)) {
      arrayFileItems.set(path, /** @type {any[] | null} */ (arrayItems.get(path)));
    }
  });

  return publishedEntry;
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
export const settlePublishedEntry = (
  entry,
  { deletion = false, cascadedEntries = new Map(), removedPaths = new Set() } = {},
) => {
  const { workflow, ...publishedEntry } = entry;
  // The new entries that rode along in the pull request are published with the entry
  const companionEntries = deletion ? [] : (workflow.companions ?? []).map(({ entry: e }) => e);
  const companionFiles = deletion ? [] : (workflow.companionFiles ?? []);

  // The companion files of the entry are published with it, or removed along with it
  const companionFileEntries = companionFiles.flatMap(({ entry: file }) =>
    file ? [removeWorkflow(file)] : [],
  );

  const removedFilePaths = deletion
    ? getCompanionFileEntries(workflow.collectionName, entry).flatMap(({ entry: file }) =>
        file ? getEntryPaths(file) : [],
      )
    : companionFiles.flatMap(({ previousPaths }) => previousPaths);

  // Include the pre-rename paths, so the entry that the pull request renamed is replaced rather
  // than left behind as a duplicate
  const paths = new Set([
    ...[publishedEntry, ...companionEntries, ...companionFileEntries].flatMap((e) =>
      getEntryPaths(e),
    ),
    ...getOwnPreviousPaths(entry),
    ...removedFilePaths,
  ]);

  const remaining = allEntries.current
    .filter((e) => !Object.values(e.locales).some(({ path }) => paths.has(path)))
    .map((e) => cascadedEntries.get(e.id) ?? e);

  allEntries.current = deletion
    ? remaining
    : [
        ...remaining,
        ...[publishedEntry, ...companionEntries, ...companionFileEntries].map(adoptBranchFiles),
      ];

  clearUnpublishedEntry(workflow.pullRequest, publishWorkflowAssets);
  removeMergedAwayAssets(removedPaths);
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
 * @param {Pick<CommitResults, 'files'>} [commit] Commit results. Omit it if the changes are yet to
 * be committed.
 * @returns {WorkflowFile[]} Files.
 */
export const applyCommitToFiles = (files, changes, commit = { files: {} }) => {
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
