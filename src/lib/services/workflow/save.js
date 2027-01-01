import { getAdditions } from '$lib/services/app/additions';
import { getAssetBlob } from '$lib/services/assets/info';
import {
  getAssetMetadataFile,
  getAssetPathFromMetadataPath,
  isAssetMetadataPath,
} from '$lib/services/assets/metadata';
import { getAssetMetadataChanges } from '$lib/services/assets/metadata-changes';
import { allAssets } from '$lib/services/assets/state';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { getLoadedSha } from '$lib/services/backends/git/shared/loaded-files';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { createFileList } from '$lib/services/backends/process';
import { toRepoChanges } from '$lib/services/backends/root-dir';
import { getCommitAuthor } from '$lib/services/backends/save';
import { findEntryByPaths } from '$lib/services/contents';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { readFileText } from '$lib/services/contents/file/text';
import { getChangedPaths } from '$lib/services/utils/file-changes';
import {
  getEditedCompanionPaths,
  getUnpublishedEntryByBranch,
  getUnpublishedEntryBySlug,
} from '$lib/services/workflow';
import { mergeWorkflowAssets, removeWorkflowAssetsAt } from '$lib/services/workflow/asset-list';
import { getUsedAssetPaths } from '$lib/services/workflow/assets';
import { getBranchName } from '$lib/services/workflow/branch';
import { getWrittenCompanionFileVersions } from '$lib/services/workflow/companion-files';
import { isCompanionListable } from '$lib/services/workflow/companion-listing';
import { findOtherCollectionFolder } from '$lib/services/workflow/entries';
import { parseForkBranchName } from '$lib/services/workflow/forks';
import { getWorkflowService } from '$lib/services/workflow/service';
import { createPullRequestTitle } from '$lib/services/workflow/title';
import {
  applyCommitToFiles,
  getPreviousPaths,
  storeUnpublishedEntry,
} from '$lib/services/workflow/unpublished-store';

/**
 * @import {
 * Asset,
 * ChangeResults,
 * CommitResults,
 * CompanionEntry,
 * CompanionFileVersion,
 * Entry,
 * FileChange,
 * CommitOptions,
 * UnpublishedEntry,
 * WorkflowFile,
 * } from '$lib/types/private';
 */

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
 * Bring the entries of other collections in the pull request up to date with the entries the save
 * has rewritten to refer to the entry, which are listed the way they would be after a reload: see
 * `parseCompanions()`. Without them, editing such an entry from a Relation field would start from
 * its published version and undo the rewrite.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection of the entry being saved.
 * @param {CompanionEntry[]} args.companions Entries already in the pull request.
 * @param {Entry[]} args.rewrittenEntries Entries rewritten by the save.
 * @param {string[]} args.revertedIds IDs of the entries put back to their published version, which
 * are no longer part of the pull request.
 * @returns {CompanionEntry[]} Entries.
 */
export const updateRewrittenCompanions = ({
  collectionName,
  companions,
  rewrittenEntries,
  revertedIds,
}) => {
  const rewritten = new Map(rewrittenEntries.map((entry) => [entry.id, entry]));

  const updated = companions.flatMap((companion) => {
    const { id } = companion.entry;
    const entry = rewritten.get(id);

    if (entry) {
      rewritten.delete(id);

      return [{ ...companion, entry }];
    }

    return revertedIds.includes(id) ? [] : [companion];
  });

  // The entries of the same collection, which can share its folder with another one, and those a
  // reload wouldn’t list, are left out
  const added = [...rewritten.values()].flatMap((entry) => {
    const names = getAssociatedCollections(entry).map(({ name }) => name);

    const name = names.includes(collectionName)
      ? findOtherCollectionFolder(entry, collectionName)?.collectionName
      : names[0];

    return name && isCompanionListable(name, entry)
      ? [{ collectionName: name, entry, edited: true }]
      : [];
  });

  return [...updated, ...added];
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
 * Read the text a file has on the configured branch, to put it back on a workflow branch.
 * @param {string} path File path.
 * @param {ReturnType<typeof resolveCacheDB>} cacheDB File cache database.
 * @returns {Promise<string>} Text.
 * @throws {Error} When the file isn’t on the configured branch, or can’t be read.
 */
export const readPublishedText = async (path, cacheDB) => {
  const text = await readFileText(path, cacheDB);

  if (text === undefined) {
    throw new Error(`The published version of ${path} could not be found.`);
  }

  return text;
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
  const publishedAsset = getPublishedAsset(path);

  const metadataFile = isAssetMetadataPath(path)
    ? getAssetMetadataFile(getAssetPathFromMetadataPath(path))
    : undefined;

  // A file removed by the pull request is on the configured branch, by definition
  if (
    !deleted &&
    !getLoadedSha(path) &&
    !publishedAsset &&
    !metadataFile &&
    !findEntryByPaths([path])
  ) {
    return { action: 'delete', slug, path };
  }

  return /** @type {FileChange} */ ({
    action: deleted ? 'create' : 'update',
    slug,
    path,
    data: publishedAsset
      ? await getAssetBlob(publishedAsset)
      : (metadataFile?.text ?? (await readPublishedText(path, cacheDB))),
  });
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
  const changedPaths = new Set(getChangedPaths(changes));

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
 * Find the published version of an entry, whose companion files may be under other names than
 * those in the pull request.
 * @param {Entry | undefined} entry Entry as it stands before a save.
 * @returns {Entry | undefined} Published entry.
 */
const getPublishedMainEntry = (entry) =>
  entry ? findEntryByPaths(getEntryPaths(entry, { includePrevious: true })) : undefined;

/**
 * Turn the creation of an entry file that the branch already has into an update, which GitLab and
 * Gitea tell apart. A locale whose file couldn’t be read is listed as turned off, so turning it on
 * again to replace the file would otherwise be refused.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes Changes to be committed.
 * @param {string[]} args.paths Paths of the entry’s own files, and those of the edited companions.
 * @param {WorkflowFile[]} [args.branchFiles] Files of the pull request, if there is one.
 * @returns {FileChange[]} Changes.
 */
const updateExistingFiles = ({ changes, paths, branchFiles = [] }) => {
  const existingPaths = new Set(
    branchFiles.flatMap(({ path, deleted }) => (!deleted && paths.includes(path) ? [path] : [])),
  );

  return changes.map((change) =>
    change.action === 'create' && existingPaths.has(change.path)
      ? { ...change, action: 'update' }
      : change,
  );
};

/**
 * Commit the given entry changes to a workflow branch, creating the branch and the pull request if
 * they don’t exist yet, and bring the stores up to date with the commit.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes Changes to be committed.
 * @param {Entry} args.savingEntry Entry being saved.
 * @param {Asset[]} [args.savingAssets] Assets to be saved along with the entry.
 * @param {CommitOptions} args.options Commit options.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {string} args.slug Slug of the entry, for the commit message.
 * @param {UnpublishedEntry | undefined} args.existingEntry Unpublished entry the changes belong to,
 * if the entry is already under review.
 * @param {string} args.branch Branch to commit to.
 * @param {Entry} [args.originalEntry] Entry being edited, before the changes.
 * @param {CompanionEntry[]} args.companions New entries of other collections in the pull request
 * after the commit.
 * @param {CompanionFileVersion[]} [args.companionFiles] Versions of the companion files of the
 * entry in the pull request after the commit. Those it holds already by default.
 * @param {string} [args.deletionGroup] ID of the selection the entry is deleted with, to be kept in
 * the pull request. See `deleteWorkflowEntry()`.
 * @returns {Promise<{ commit: CommitResults, unpublishedEntry: UnpublishedEntry,
 * savedAssets: Asset[] }>} Commit results, the entry as stored, and the saved assets.
 */
export const commitWorkflowChanges = async ({
  changes,
  savingEntry,
  savingAssets = [],
  options,
  collectionName,
  fileName,
  slug,
  existingEntry,
  branch,
  originalEntry,
  companions,
  companionFiles = existingEntry?.workflow.companionFiles,
  deletionGroup,
}) => {
  const workflow = getWorkflowService();

  // The assets the draft no longer uses go along with the changes, but not into the commit message
  // or the title, which describe what the user has done
  const replacedAssetChanges = existingEntry
    ? await getReplacedAssetChanges({
        existingEntry,
        // The companion files held after the commit use their assets too
        savingEntry: companionFiles?.length
          ? /** @type {UnpublishedEntry} */ ({ ...savingEntry, workflow: { companionFiles } })
          : savingEntry,
        companions,
        changes,
        slug,
      })
    : [];

  const branchFiles = existingEntry?.workflow.pullRequest.files;

  // The metadata files of the assets moved or taken off the branch go along with them, found where
  // they are on the branch. One left at the path of a new upload goes as well, but not one at the
  // path of an asset put back as published, which keeps its metadata
  const allChanges = [
    ...updateExistingFiles({
      changes,
      paths: [...getEntryPaths(savingEntry), ...getEditedCompanionPaths(companions).paths],
      branchFiles,
    }),
    ...replacedAssetChanges,
    ...getAssetMetadataChanges(changes, { branchFiles, clearOrphans: true }),
    ...getAssetMetadataChanges(replacedAssetChanges, { branchFiles }),
  ];

  const { commit, pullRequest } = await workflow.savePullRequest({
    changes: allChanges,
    options,
    branch,
    // The commit message the backend writes names the paths relative to the repository root, so
    // the title does as well
    title: createPullRequestTitle(toRepoChanges(changes), options),
    status: 'draft',
    pullRequest: existingEntry?.workflow.pullRequest,
    deletionGroup,
  });

  // Tells whether a scheduled publish can follow the commit, here or once it’s all stored
  getAdditions()?.recordScheduleCommit(branch, commit);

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

  // What the changes were formatted with, and updated, which the next save needs: a draft opened
  // before the pull request was last read holds the record its save used, as its entry doesn’t
  // take the one read since. See `buildEntryFileChanges()`
  const branchFileRecord =
    savingEntry.branchFileRecord ??
    originalEntry?.branchFileRecord ??
    existingEntry?.branchFileRecord;

  const unpublishedEntry = storeUnpublishedEntry(
    {
      ...savingEntry,
      ...(branchFileRecord ? { branchFileRecord } : {}),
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
      companions,
      companionFiles,
    },
  );

  removeWorkflowAssetsAt(branch, new Set(replacedAssetChanges.map(({ path }) => path)));
  mergeWorkflowAssets(savedAssets);

  return { commit: { ...commit, author: commitAuthor }, unpublishedEntry, savedAssets };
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
 * @param {{ collectionName: string, entry: Entry }[]} [args.companionEntries] Companion files of
 * the entry written by the save, given with their companion collections.
 * @param {Entry[]} [args.rewrittenEntries] Other entries the save rewrites to refer to the entry,
 * or moves along with it.
 * @param {string[]} [args.revertedIds] IDs of the entries in the pull request the save puts back to
 * their published version.
 * @param {boolean} [args.keepMain] Whether the main file of the entry is left as it is, in which
 * case the `savingEntry` isn’t stored.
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
  companionEntries = [],
  rewrittenEntries = [],
  revertedIds = [],
  keepMain = false,
}) => {
  // The message the user enters goes into the title of a new pull request as well as the commit
  const commitOptions = await promptCommitMessage(changes, options);

  const { existingEntry, branch } = resolveWorkflowBranch({
    collectionName,
    slug,
    entry: originalEntry,
  });

  const companionFiles = companionEntries.length
    ? getWrittenCompanionFileVersions({
        collectionName,
        versions: existingEntry?.workflow.companionFiles,
        publishedEntry: getPublishedMainEntry(existingEntry ?? originalEntry),
        written: companionEntries,
      })
    : existingEntry?.workflow.companionFiles;

  const { commit, unpublishedEntry, savedAssets } = await commitWorkflowChanges({
    changes,
    // A main file that isn’t written keeps what the pull request or the branch holds
    savingEntry: (keepMain ? (existingEntry ?? originalEntry) : undefined) ?? savingEntry,
    savingAssets,
    options: commitOptions,
    collectionName,
    fileName,
    slug,
    existingEntry,
    branch,
    originalEntry,
    companions: mergeCompanions(
      updateRewrittenCompanions({
        collectionName,
        companions: existingEntry?.workflow.companions ?? [],
        rewrittenEntries,
        revertedIds,
      }),
      companions,
    ),
    companionFiles,
  });

  // A publish scheduled with Sveltia CMS Additions is pinned to the commit it was checked at, so it
  // follows the entry to the new one, once checked again. Not awaited, as the save is done
  getAdditions()?.renewEntrySchedule(unpublishedEntry);

  return { commit, savedEntries: [unpublishedEntry], savedAssets };
};
