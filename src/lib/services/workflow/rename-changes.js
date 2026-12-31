/**
 * Work out what renaming an entry again in a pull request means for the other entries. The branch
 * already holds the rewrites of the earlier rename, while the entries in the store are the
 * published ones, so the files are worked out from the published version of the entry to the one
 * being saved, which is what the publish check compares the pull request with, and the branch is
 * brought in line with them.
 */

import { findEntryByPaths } from '$lib/services/contents';
import {
  buildNestedMoveChanges,
  updateCanonicalSlug,
} from '$lib/services/contents/collection/nested/move';
import { rewriteEntryAssetReferences } from '$lib/services/contents/draft/save/asset-references';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import { buildReferenceChanges } from '$lib/services/contents/draft/save/reference-changes';
import { buildTargetChanges } from '$lib/services/contents/entry/cascade';
import { getBranchRelocations } from '$lib/services/contents/entry/links/relocations';
import { createLinkUpdater, findLinkTargets } from '$lib/services/contents/entry/links/update';
import { recordSitePaths } from '$lib/services/contents/entry/path-records';
import { getEntryLocaleFile, getEntryPaths } from '$lib/services/contents/entry/paths';
import {
  buildCascadeChanges,
  collectRenameTargets,
} from '$lib/services/contents/entry/relations/cascade/update';
import { getUnpublishedEntryByBranch, getUpdatedEntry } from '$lib/services/workflow';
import { findBranchEdits, isRewritten } from '$lib/services/workflow/branch-edits';
import { buildRewriteFiles } from '$lib/services/workflow/merge-checks';
import { getFileRevertChange } from '$lib/services/workflow/save';
import { applyCommitToFiles } from '$lib/services/workflow/unpublished-store';

/**
 * @import { BranchEdit } from '$lib/services/workflow/branch-edits';
 * @import {
 * Entry,
 * FileChange,
 * InternalCollection,
 * InternalCollectionFile,
 * LocalizedEntry,
 * SavingEntryUpdater,
 * UnpublishedEntry,
 * WorkflowFile,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

/**
 * Check whether two versions of an entry are in different places, in any locale. A translation’s
 * folder can be renamed on its own.
 * @param {Entry} entry Entry.
 * @param {Entry} otherEntry Another version of the entry.
 * @returns {boolean} Result.
 */
const isRelocated = (entry, otherEntry) =>
  entry.slug !== otherEntry.slug ||
  Object.entries(entry.locales).some(([locale, { path }]) => {
    const newPath = otherEntry.locales[locale]?.path;

    return newPath !== undefined && newPath !== path;
  });

/**
 * Get the files changed on the branch, keyed by path. The path a file has been renamed from is
 * listed as deleted.
 * @param {WorkflowFile[]} files Files of the pull request.
 * @returns {Map<string, WorkflowFile>} Files.
 */
const getBranchFiles = (files) => {
  const branchFiles = new Map(files.map((file) => [file.path, file]));

  files.forEach(({ previousPath }) => {
    if (previousPath && !branchFiles.has(previousPath)) {
      branchFiles.set(previousPath, { path: previousPath, sha: '', size: 0, deleted: true });
    }
  });

  return branchFiles;
};

/**
 * Put an entry where another version of it is, keeping its content.
 * @param {Entry} entry Entry.
 * @param {Entry} location Version of the entry at the place to go to.
 * @returns {Entry} Entry.
 */
const placeEntry = (entry, location) => ({
  ...entry,
  slug: location.slug,
  subPath: location.subPath,
  locales: Object.fromEntries(
    Object.entries(entry.locales).map(([locale, localizedEntry]) => {
      // Only the files at the published and moved paths are read, so a locale that isn’t published
      // is one added to the single file the other locales are in
      const { slug, path } = /** @type {LocalizedEntry} */ (
        getEntryLocaleFile(location, { locale })
      );

      return [locale, { ...localizedEntry, slug, path }];
    }),
  ),
});

/**
 * Give an entry edited on the branch its published paths back, along with the values worked out
 * from them, but otherwise keeping its content, so it can be moved from there again. The references
 * to its own assets by an absolute path are the exception: they go straight to where the entry ends
 * up, as an asset added on the branch isn’t known at the published path.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the entry.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the entry.
 * @param {Entry} args.entry Entry, with its references updated.
 * @param {UnpublishedEntry} args.branchVersion Entry as it is on the branch: see
 * {@link toBranchVersion}.
 * @param {Entry} args.publishedEntry Published version of the entry.
 * @param {Entry} args.destination Version of the entry at the place it’s going to be.
 * @returns {Promise<Entry>} Entry at the published paths.
 */
const rebaseEntry = async ({
  collection,
  collectionFile,
  entry,
  branchVersion,
  publishedEntry,
  destination,
}) => {
  const rewrittenEntry = await rewriteEntryAssetReferences({
    collection,
    collectionFile,
    originalEntry: branchVersion,
    savingEntry: placeEntry(entry, destination),
  });

  const rebasedEntry = placeEntry(rewrittenEntry, publishedEntry);

  if (!isRelocated(publishedEntry, entry)) {
    return rebasedEntry;
  }

  // Takes off the alias of the published path, which the entry is now back at
  return recordSitePaths({
    collection,
    originalEntry: branchVersion,
    entry: updateCanonicalSlug({ collection, entry: rebasedEntry }),
  });
};

/**
 * Mark an entry as one of the pull request, renamed from its published paths, so the aliases are
 * worked out against the published version, and its assets are those on the branch.
 * @param {BranchEdit} edit Edited entry.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {UnpublishedEntry} Entry.
 */
const toBranchVersion = ({ entry, publishedEntry }, pullRequest) =>
  /** @type {UnpublishedEntry} */ ({
    ...entry,
    workflow: { pullRequest, previousPaths: getEntryPaths(publishedEntry) },
  });

/**
 * Update the references and links in the entries edited on the branch, from both the published
 * version of the renamed entry, which edits may have been made from, and the version on the branch.
 * @param {object} args Arguments.
 * @param {BranchEdit[]} args.edits Edited entries.
 * @param {Entry[]} args.originalEntries Versions of the renamed entry to update references from.
 * @param {ReturnType<typeof createLinkUpdater>} args.links Link updater.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {Parameters<typeof buildCascadeChanges>[0]} args.cascadeArgs Arguments for
 * `buildCascadeChanges()`.
 * @returns {Promise<Map<string, Entry>>} Updated entries, keyed by ID.
 */
const updateEditedReferences = async ({
  edits,
  originalEntries,
  links,
  pullRequest,
  cascadeArgs,
}) => {
  /**
   * Update the references from one version of the renamed entry.
   * @param {Map<string, Entry>} updated Entries updated so far.
   * @param {Entry} originalEntry Version of the renamed entry.
   * @returns {Promise<Map<string, Entry>>} Updated entries.
   */
  const update = async (updated, originalEntry) => {
    const { savingEntries } = await buildCascadeChanges({
      ...cascadeArgs,
      originalEntry,
      originalEntries: edits.map((edit) => toBranchVersion(edit, pullRequest)),
      /**
       * List the edited entries in a collection.
       * @param {string} name Collection name.
       * @returns {Entry[]} Entries.
       */
      getEntries: (name) =>
        edits
          .filter(({ collectionNames }) => collectionNames.has(name))
          .map(({ entry }) => updated.get(entry.id) ?? entry),
    });

    return new Map([...updated, ...new Map(savingEntries.map((entry) => [entry.id, entry]))]);
  };

  // One after the other, as each update starts from the result of the one before
  const updatedEntries = await originalEntries.reduce(
    async (result, originalEntry) => update(await result, originalEntry),
    Promise.resolve(/** @type {Map<string, Entry>} */ (new Map())),
  );

  edits.forEach(({ entry }) => {
    const linkUpdate = links.find(updatedEntries.get(entry.id) ?? entry);

    if (linkUpdate) {
      updatedEntries.set(entry.id, linkUpdate.entry);
    }
  });

  return updatedEntries;
};

/**
 * Fit a change worked out from the published files to what the branch holds. A file can’t be moved
 * from a path the branch has vacated, updated where there is none, or created where there is one,
 * and the SHA of a file changed on the branch isn’t the one on the configured branch.
 * @param {FileChange} change Change.
 * @param {Map<string, WorkflowFile>} branchFiles Files changed on the branch.
 * @returns {FileChange} Change.
 */
const fitToBranch = (change, branchFiles) => {
  const { action, path, previousPath, previousSha, ...rest } = change;

  /**
   * Check whether the branch has a file at the given path.
   * @param {string} filePath Path.
   * @returns {boolean} Result.
   */
  const exists = (filePath) => {
    const file = branchFiles.get(filePath);

    return file ? !file.deleted : !!findEntryByPaths([filePath]);
  };

  const moving = !!previousPath && exists(previousPath);

  return {
    ...rest,
    action: moving ? action : exists(path) ? 'update' : 'create',
    path,
    ...(moving ? { previousPath } : {}),
    // Left out when it’s not known what the branch holds, for the backend to look it up
    ...(previousSha && (moving || !previousPath) && !branchFiles.has(previousPath ?? path)
      ? { previousSha }
      : {}),
  };
};

/**
 * Work out the changes to the other entries for a save that renames or moves an entry that already
 * has a pull request and a published version, or changes the URL of its page.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the entry.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the entry.
 * @param {Entry} args.originalEntry Entry in the pull request, as the draft was opened with it.
 * @param {Entry} args.savingEntry Entry being saved.
 * @param {FileChange[]} args.changes Changes of the entry’s own files.
 * @param {Entry[]} args.pendingEntries Entries created or edited from a Relation field, which the
 * save writes itself.
 * @param {SavingEntryUpdater} [args.updateEntry] See `buildCascadeChanges()`.
 * @param {FileChange[]} [args.branchChanges] Changes to the files of other entries the branch is
 * getting in the same commit.
 * @returns {Promise<{ changes: FileChange[], cascadeEntries: Entry[], movedEntries: Entry[],
 * revertedIds: string[] } | undefined>} Changes, rewritten and moved entries, and the IDs of the
 * entries in the pull request put back to their published version. `undefined` if the save doesn’t
 * call for any of this, and the changes are worked out from the entry before the save.
 * @throws {Error} When a referencing entry can’t be rewritten: see `buildCascadeChanges()`.
 */
export const buildRenameChanges = async ({
  collection,
  collectionFile,
  originalEntry,
  savingEntry,
  changes,
  pendingEntries,
  updateEntry,
  branchChanges = [],
}) => {
  const { branch } = /** @type {UnpublishedEntry} */ (originalEntry).workflow.pullRequest;

  // The pull request may have been read again since the draft was opened, e.g. with a colleague’s
  // save the user has chosen to overwrite
  const branchEntry =
    getUnpublishedEntryByBranch(branch) ?? /** @type {UnpublishedEntry} */ (originalEntry);

  const publishedEntry = getUpdatedEntry(branchEntry);

  if (
    !publishedEntry ||
    (!isRelocated(branchEntry, savingEntry) &&
      // The URL can also depend on any other value, like a date
      !createLinkUpdater([{ id: publishedEntry.id, before: branchEntry, after: savingEntry }])
        .active)
  ) {
    return undefined;
  }

  const { pullRequest, companions = [] } = branchEntry.workflow;
  const branchFiles = getBranchFiles(applyCommitToFiles(pullRequest.files, branchChanges));
  const targetArgs = { collection, collectionFile, originalEntry: publishedEntry };
  // What the earlier rename has put on the branch
  const branchTargets = collectRenameTargets({ ...targetArgs, savingEntry: branchEntry });

  const rewrites = await buildRewriteFiles({
    collection,
    collectionFile,
    updatedEntry: publishedEntry,
    entry: branchEntry,
    targets: branchTargets,
    moved: true,
  });

  /**
   * Get the entries that move along when the published entry goes where the given version is.
   * @param {Entry} movedEntry Version of the entry.
   * @returns {Promise<Map<string, Entry>>} Entries at their new paths, keyed by ID.
   */
  const getMovedEntries = async (movedEntry) => {
    const { savingEntries } = await buildNestedMoveChanges({
      collection,
      originalEntry: publishedEntry,
      savingEntry: movedEntry,
      updatedEntries: [],
      dryRun: true,
    });

    return new Map(savingEntries.map((entry) => [entry.id, entry]));
  };

  const movedOnBranch = await getMovedEntries(branchEntry);
  // Where the entries end up this time
  const destinations = await getMovedEntries(savingEntry);

  // An entry that both moves and refers to the renamed one is written by the move
  /** @type {Map<string, InternalCollection>} */
  const writtenEntries = new Map([
    ...[
      ...findLinkTargets({ ...targetArgs, savingEntry: branchEntry }),
      ...findLinkTargets({ ...targetArgs, savingEntry }),
      ...branchTargets,
      ...collectRenameTargets({ ...targetArgs, savingEntry }),
    ].map((target) => /** @type {const} */ ([target.entry.id, target.collection])),
    ...[...movedOnBranch.keys(), ...destinations.keys()].map(
      (id) => /** @type {const} */ ([id, collection]),
    ),
  ]);

  const pendingIds = pendingEntries.map(({ id }) => id);

  const { edits, removedIds } = await findBranchEdits({
    branchFiles,
    rewrites,
    movedEntries: movedOnBranch,
    writtenEntries,
    // The entry itself, and those the save writes from a Relation field
    excludeIds: new Set([publishedEntry.id, ...pendingIds]),
  });

  const updated = await updateEditedReferences({
    edits,
    originalEntries: [publishedEntry, branchEntry],
    links: createLinkUpdater(
      getBranchRelocations({
        collection,
        collectionFile,
        publishedEntry,
        branchEntry,
        savingEntry,
      }),
    ),
    pullRequest,
    cascadeArgs: { collection, collectionFile, savingEntry, updateEntry },
  });

  const editedEntries = await Promise.all(
    edits.map((edit) =>
      rebaseEntry({
        ...edit,
        entry: updated.get(edit.entry.id) ?? edit.entry,
        branchVersion: toBranchVersion(edit, pullRequest),
        destination: destinations.get(edit.entry.id) ?? edit.publishedEntry,
      }),
    ),
  );

  const published = await buildReferenceChanges(
    {
      ...targetArgs,
      savingEntry,
      updateEntry,
      excludeIds: new Set([...edits.map(({ entry }) => entry.id), ...removedIds]),
      excludeLinkIds: pendingIds,
    },
    editedEntries,
  );

  const movedIds = new Set(published.movedEntries.map(({ id }) => id));

  // The edited entries the move doesn’t take along are written where they’re published, unless
  // the branch can keep them as they are
  const rewrittenEdits = edits.flatMap((edit, index) => {
    const { entry, publishedEntry: original } = edit;

    return !movedIds.has(entry.id) && (updated.has(entry.id) || isRelocated(original, entry))
      ? [{ ...edit, entry: editedEntries[index] }]
      : [];
  });

  const edited = await buildTargetChanges({ targets: rewrittenEdits });
  const newChanges = [...published.changes, ...edited.changes];
  const cascadeEntries = [...published.cascadeEntries, ...edited.savingEntries];

  const writtenPaths = new Set([
    ...[...changes, ...newChanges].flatMap(({ path, previousPath }) => [path, previousPath]),
    ...pendingEntries.flatMap((entry) => getEntryPaths(entry)),
  ]);

  const writtenIds = new Set([...movedIds, ...rewrittenEdits.map(({ entry }) => entry.id)]);

  // An edited entry written elsewhere leaves its file behind
  const carriedPaths = new Set(
    edits.flatMap(({ entry }) => (writtenIds.has(entry.id) ? getEntryPaths(entry) : [])),
  );

  const cacheDB = resolveCacheDB();

  // The files the earlier rename wrote that this one leaves alone go back to how they’re
  // published, unless they have been edited since
  const revertChanges = await Promise.all(
    [...new Set([...rewrites.keys(), ...carriedPaths])].flatMap((path) => {
      const file = branchFiles.get(path);

      // A file that’s gone and isn’t published either has nothing to go back to
      return !file ||
        writtenPaths.has(path) ||
        (file.deleted && !findEntryByPaths([path])) ||
        !(carriedPaths.has(path) || isRewritten(path, file, rewrites))
        ? []
        : [getFileRevertChange(file, savingEntry.slug, cacheDB)];
    }),
  );

  const keptIds = new Set([
    ...[...cascadeEntries, ...published.movedEntries, ...edits.map(({ entry }) => entry)].map(
      ({ id }) => id,
    ),
    ...removedIds,
    ...pendingIds,
  ]);

  return {
    changes: [...newChanges.map((change) => fitToBranch(change, branchFiles)), ...revertChanges],
    cascadeEntries,
    movedEntries: published.movedEntries,
    // The listed entries that held nothing but the earlier rewrite
    revertedIds: companions.flatMap(({ entry, edited: isEdited }) =>
      isEdited && !keptIds.has(entry.id) && getEntryPaths(entry).some((path) => rewrites.has(path))
        ? [entry.id]
        : [],
    ),
  };
};
