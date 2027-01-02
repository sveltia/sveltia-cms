import { getAssetFolder } from '$lib/services/assets/folders';
import {
  getAssetMetadataFile,
  getAssetMetadataPath,
  getAssetPathFromMetadataPath,
  isAssetMetadataPath,
} from '$lib/services/assets/metadata';
import { isInCmsFolder } from '$lib/services/assets/reserved';
import { allAssets } from '$lib/services/assets/state';
import {
  createEntryChangedRefusal,
  createRefusal,
} from '$lib/services/backends/git/shared/publish-refusal';
import { getCollection } from '$lib/services/contents/collection';
import { getCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { buildNestedMoveChanges } from '$lib/services/contents/collection/nested/move';
import { planEntryAssetMoves } from '$lib/services/contents/draft/save/asset-move';
import { getEntryRelativeAssets } from '$lib/services/contents/entry/assets';
import { buildTargetChanges } from '$lib/services/contents/entry/cascade';
import { getRelocations } from '$lib/services/contents/entry/links/relocations';
import { collectLinkTargets, createLinkUpdater } from '$lib/services/contents/entry/links/update';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { collectRenameTargets } from '$lib/services/contents/entry/relations/cascade/update';
import { getEditedCompanionPaths, getUpdatedEntry } from '$lib/services/workflow';
import { getEntryAssetVersion } from '$lib/services/workflow/assets';
import { getDeletionTargets } from '$lib/services/workflow/deletion-targets';
import {
  getDisplayedAssetPaths,
  getPublishableAssetPaths,
} from '$lib/services/workflow/displayed-assets';
import { findWronglyLinkedPaths } from '$lib/services/workflow/entries';
import { findHiddenTextPaths } from '$lib/services/workflow/hidden-text';
import {
  assertMergeable,
  isAssetUpload,
  REGULAR_FILE_MODES,
} from '$lib/services/workflow/merge-rules';
import { isSVG } from '$lib/services/workflow/publishable-assets';
import { findUnshownContentPaths } from '$lib/services/workflow/unshown-content';
import { classifyPath } from '$lib/services/workflow/verify';

/**
 * @import {
 * Asset,
 * CascadeTarget,
 * Entry,
 * InternalCollection,
 * InternalCollectionFile,
 * UnpublishedEntry,
 * WorkflowBackendService,
 * WorkflowChangedFile,
 * WorkflowFile,
 * WorkflowMergeState,
 * } from '$lib/types/private';
 * @import { PublishRefusal } from '$lib/services/backends/git/shared/publish-refusal';
 * @import { PathChange } from '$lib/services/workflow/merge-rules';
 * @import { EntryVersion } from '$lib/services/workflow/published-versions';
 */

/**
 * Split the given changed files into the paths they touch.
 * @param {WorkflowChangedFile[]} files Changed files.
 * @returns {PathChange[]} Path changes.
 */
const getPathChanges = (files) =>
  files.flatMap(({ path, status, previousPath, mode }) => {
    if (status === 'renamed') {
      return /** @type {PathChange[]} */ ([
        ...(previousPath ? [{ path: previousPath, change: 'removed' }] : []),
        { path, change: 'added', mode },
      ]);
    }

    return [{ path, change: status, mode }];
  });

/**
 * Get the entries whose references to the given entry the CMS rewrites along with it: those
 * referencing its published version when it’s renamed, or when it’s deleted. A selection of entries
 * is deleted with the same rewrite in each pull request, so the references to the other entries
 * deleted with it count as well: see `getDeletionSelection()`. The entries are worked out from the
 * published ones, the way the CMS did when it committed the rewrite.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Unpublished entry being published.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the entry.
 * @param {Entry | undefined} args.updatedEntry Published version of the entry.
 * @param {boolean} args.deletion Whether the entry is being deleted.
 * @param {boolean} [args.components] Whether to update the references made by editor components.
 * @param {EntryVersion['getEntries']} [args.getEntries] Function listing the entries to look into
 * in a collection, the published ones by default.
 * @returns {CascadeTarget[]} Referencing entries, with their references rewritten.
 */
const getReferencingTargets = ({
  entry,
  collection,
  collectionFile,
  updatedEntry,
  deletion,
  components,
  getEntries,
}) =>
  deletion
    ? getDeletionTargets(entry, { collection, collectionFile, components, getEntries })
    : collectRenameTargets({
        collection,
        collectionFile,
        originalEntry: updatedEntry,
        savingEntry: entry,
        components,
        getEntries,
      });

/**
 * Build the files of the other entries written along with an entry that has been renamed or moved
 * since its published version, whose page has gone to another URL, or that is being deleted.
 * Nothing remembered about the files is changed, as they’re only looked at.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the entry.
 * @param {Entry | undefined} args.updatedEntry Published version of the entry.
 * @param {Entry} args.entry Entry being published or saved.
 * @param {CascadeTarget[]} args.targets Referencing entries.
 * @param {boolean} args.moved Whether the entry is being moved.
 * @param {Entry[]} [args.updatedEntries] Entries moving along as they’re to be moved: see
 * {@link buildNestedMoveChanges}.
 * @param {boolean} [args.recordRedirects] Whether to record the previous paths in the `aliases`.
 * @param {boolean} [args.updateLinks] Whether to update the links to the pages that go to another
 * URL. `false` is for a deletion, and reproduces the files earlier versions of the CMS wrote.
 * @param {EntryVersion} [args.version] Version of another entry to build the files of, instead of
 * all the published entries.
 * @returns {Promise<Map<string, string | null>>} Text of each file, keyed by path, or `null` for a
 * file moved away.
 */
export const buildRewriteFiles = async ({
  collection,
  collectionFile,
  updatedEntry,
  entry,
  targets,
  moved,
  updatedEntries,
  recordRedirects,
  updateLinks = true,
  version,
}) => {
  /** @type {Map<string, string | null>} */
  const files = new Map();
  const { getEntries, fileStates } = version ?? {};
  const options = { recordRedirects, dryRun: true, fileStates };
  const originalEntries = version ? [version.entry] : undefined;
  const placeArgs = { collection, originalEntry: updatedEntry, savingEntry: entry };

  const links = createLinkUpdater(
    updateLinks ? getRelocations({ ...placeArgs, collectionFile }) : [],
  );

  const [{ changes: cascadeChanges }, { changes: moveChanges, savingEntries: movedEntries }] =
    await Promise.all([
      buildTargetChanges({
        targets: targets.map((target) => ({ ...target, entry: links.update(target.entry) })),
        originalEntries,
        ...options,
      }),
      moved
        ? buildNestedMoveChanges({
            ...placeArgs,
            /**
             * Update the links in an entry moving along.
             * @param {Entry} movedEntry Entry.
             * @returns {Promise<Entry>} Updated entry.
             */
            updateEntry: async (movedEntry) => links.update(movedEntry),
            updatedEntries,
            getEntries,
            ...options,
          })
        : { changes: [], savingEntries: [] },
    ]);

  const { changes: linkChanges } = await buildTargetChanges({
    targets: updatedEntry
      ? collectLinkTargets({
          links,
          collection,
          originalEntry: updatedEntry,
          excludeIds: [...targets.map((target) => target.entry), ...movedEntries].map(
            ({ id }) => id,
          ),
          entries: originalEntries,
        })
      : [],
    originalEntries,
    ...options,
  });

  // In the order the save commits them, so a file written twice is left the way the last write
  // leaves it
  [...cascadeChanges, ...moveChanges, ...linkChanges].forEach(({ path, previousPath, data }) => {
    if (previousPath) {
      files.set(previousPath, null);
    }

    files.set(path, /** @type {string} */ (data));
  });

  return files;
};

/**
 * Get the other entries’ files the CMS writes along with the given entry: those of the entries
 * whose references to it a rename or a deletion rewrites, those of the entries with a link to a
 * page whose URL changes, and, in a nested collection with subfolders, those of the entries below
 * the folder of an entry being moved, which move along with it. They’re worked out from the
 * published entries with the same functions the CMS committed them with, so the pull request has to
 * hold them exactly as written: the board doesn’t show them, and checking their paths alone would
 * let any change to such an entry through.
 *
 * A pull request saved by an earlier version of the CMS holds these files without the links
 * updated. An even earlier one also holds them without the previous path of each entry added to its
 * `aliases`, or without the references made by editor components updated, or both. An entry that
 * moves along can also hold its references to the moved entry as they were. So those forms are
 * accepted as well. They’re only worked out when a file on the branch differs from the current
 * form.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Unpublished entry being published.
 * @param {InternalCollection | undefined} args.collection Collection the entry belongs to.
 * @param {Entry | undefined} args.updatedEntry Published version of the entry.
 * @param {boolean} args.deletion Whether the entry is being deleted.
 * @param {boolean} args.moved Whether the entry is being moved.
 * @param {Map<string, WorkflowFile>} args.branchFiles Files on the branch, keyed by path.
 * @param {EntryVersion} [args.version] Version of another entry to get the files of, instead of all
 * the published entries.
 * @returns {Promise<Map<string, (string | null)[]>>} Accepted texts of each file written, keyed by
 * path, with the current form first, or `[null]` for a file moved away.
 */
export const getExpectedRewrites = async ({
  entry,
  collection,
  updatedEntry,
  deletion,
  moved,
  branchFiles,
  version,
}) => {
  if (!collection) {
    return new Map();
  }

  const collectionFile = getCollectionFile(collection, entry.workflow.fileName);
  const { getEntries } = version ?? {};
  const targetArgs = { entry, collection, collectionFile, updatedEntry, deletion, getEntries };
  const targets = getReferencingTargets(targetArgs);

  /**
   * Build the files written along with the entry.
   * @param {{ recordRedirects?: boolean, updatedEntries?: Entry[], updateLinks?: boolean }} options
   * Options. `updatedEntries` is for the entries moving along: see {@link buildNestedMoveChanges}.
   * @param {CascadeTarget[]} [referencingTargets] Referencing entries.
   * @returns {Promise<Map<string, string | null>>} Text of each file, keyed by path.
   */
  const build = (options, referencingTargets = targets) =>
    buildRewriteFiles({
      collection,
      collectionFile,
      updatedEntry,
      entry,
      targets: referencingTargets,
      moved,
      version,
      ...options,
    });

  // Nothing goes to another URL with a deletion
  const current = await build({ updateLinks: !deletion });

  const differs = [...current].some(
    ([path, text]) => branchFiles.has(path) && branchFiles.get(path)?.text !== text,
  );

  /** @type {Map<string, string | null>[]} */
  const earlierForms = [];

  if (differs) {
    const plainTargets = getReferencingTargets({ ...targetArgs, components: false });
    const updateLinks = false;
    // The entries moving along were moved as stored, without the references updated
    const oldOptions = { updateLinks, updatedEntries: [] };

    earlierForms.push(
      ...(await Promise.all([
        build({ updateLinks }),
        build({ ...oldOptions, recordRedirects: false }),
        build(oldOptions, plainTargets),
        build({ ...oldOptions, recordRedirects: false }, plainTargets),
      ])),
    );
  }

  return new Map(
    [...current].map(([path, text]) => [
      path,
      // The earlier forms only change the text of a file, or leave it out
      [
        text,
        ...earlierForms.filter((form) => form.has(path)).map((form) => form.get(path) ?? null),
      ],
    ]),
  );
};

/**
 * Get the assets the CMS moves along with the given entry, in a collection storing them with the
 * entries: everything below a folder the entry occupies by itself goes to the folder it occupies
 * now, as is, though folders being merged can have files renamed or dropped: see
 * {@link planEntryAssetMoves}. So are the folders of the companion files the pull request moves.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Unpublished entry being published.
 * @param {InternalCollection | undefined} args.collection Collection the entry belongs to.
 * @param {Entry} args.updatedEntry Published version of the entry.
 * @param {string[]} args.uploadedPaths Assets the pull request adds or changes.
 * @param {Map<string, WorkflowFile>} args.branchFiles Files on the branch, keyed by path.
 * @returns {{ removedPaths: Set<string>, addedSHAs: Map<string, string> }} Paths the assets are
 * moved from, and the Git object ID of each asset keyed by the path it’s moved to. The latter
 * includes the metadata files of the assets, which are moved along with them.
 */
const getMovedAssets = ({ entry, collection, updatedEntry, uploadedPaths, branchFiles }) => {
  const { fileName } = entry.workflow;
  const removedPaths = new Set();
  /** @type {Map<string, string>} */
  const addedSHAs = new Map();

  if (
    !collection ||
    !getAssetFolder({ collectionName: collection.name, fileName })?.entryRelative
  ) {
    return { removedPaths, addedSHAs };
  }

  const publishedFiles = getCompanionFileEntries(collection.name, updatedEntry);

  const companionMoves = (entry.workflow.companionFiles ?? []).flatMap((version) => {
    const originalEntry = publishedFiles.find(({ name }) => name === version.name)?.entry;
    const fileCollection = getCollection(version.collectionName);

    return originalEntry && version.entry && fileCollection
      ? [{ collection: fileCollection, originalEntry, savingEntry: version.entry }]
      : [];
  });

  const publishedSHAs = new Set(
    allAssets.current.map((asset) => getEntryAssetVersion(asset, updatedEntry)?.sha),
  );

  const { moves, deletions } = planEntryAssetMoves({
    collection,
    originalEntry: updatedEntry,
    savingEntry: entry,
    // What the save wrote apart from the moves, which the names were picked around: a file with
    // content none of the published assets has
    takenPaths: new Set(
      uploadedPaths.filter((path) => !publishedSHAs.has(branchFiles.get(path)?.sha)),
    ),
    companionMoves,
  });

  deletions.forEach(({ path }) => {
    removedPaths.add(path);
  });

  moves.forEach(({ asset: { path, sha }, path: newPath }) => {
    const metadataFile = getAssetMetadataFile(path);

    removedPaths.add(path);
    addedSHAs.set(newPath, sha);

    if (metadataFile) {
      addedSHAs.set(getAssetMetadataPath(newPath), metadataFile.sha);
    }
  });

  return { removedPaths, addedSHAs };
};

/**
 * What the CMS knows about the assets a pull request may change.
 * @typedef {object} AssetChangeContext
 * @property {Set<string>} deletedAssetPaths Assets removed along with a deleted entry.
 * @property {Set<string>} movedAssetPaths Paths the assets of a moved entry are moved from.
 * @property {Map<string, string>} movedAssetSHAs Git object ID of each moved asset and metadata
 * file, keyed by the path it’s moved to.
 * @property {Set<string>} usedAssetPaths Assets the entry uses that the pull request adds or
 * changes.
 * @property {Map<string, WorkflowFile>} branchFiles Files on the branch, keyed by path.
 */

/**
 * Check whether the given change to the metadata file of an asset is one the CMS makes along with
 * the entry. The metadata file of an asset is removed, or moved as is, along with the asset. One
 * left where a new asset is uploaded is removed as well. An asset the entry uses, which the pull
 * request uploads, can come with metadata of its own, such as the credit of a stock photo, which
 * can also be edited or cleared in the entry, e.g. that of a published photo replaced with another
 * file.
 * @param {PathChange} pathChange Path change of a metadata file. A file that’s still there after
 * the merge has to be a regular one, which the caller checks.
 * @param {AssetChangeContext} context Context.
 * @returns {boolean} Result.
 */
const isExpectedMetadataChange = (
  { path, change },
  { deletedAssetPaths, movedAssetPaths, movedAssetSHAs, usedAssetPaths, branchFiles },
) => {
  const assetPath = getAssetPathFromMetadataPath(path);

  if (change === 'removed') {
    return (
      deletedAssetPaths.has(assetPath) ||
      movedAssetPaths.has(assetPath) ||
      usedAssetPaths.has(assetPath)
    );
  }

  const sha = movedAssetSHAs.get(path);

  // A moved asset keeps its metadata as published; a file left at its new path may have been
  // written over with it
  if (movedAssetSHAs.has(assetPath)) {
    return sha !== undefined && branchFiles.get(path)?.sha === sha;
  }

  return usedAssetPaths.has(assetPath);
};

/**
 * Check whether the given change to an asset is one the CMS makes along with the entry. Nothing in
 * the folder the CMS is served from is an asset of an entry, whatever the change.
 * @param {PathChange} pathChange Path change of an asset.
 * @param {AssetChangeContext} context Context.
 * @returns {boolean} Result.
 */
const isExpectedAssetChange = (
  { path, change, mode },
  { deletedAssetPaths, movedAssetPaths, movedAssetSHAs, usedAssetPaths, branchFiles },
) => {
  if (change === 'removed') {
    return !isInCmsFolder(path) && (deletedAssetPaths.has(path) || movedAssetPaths.has(path));
  }

  if (!isAssetUpload({ path, change, mode })) {
    return false;
  }

  const sha = movedAssetSHAs.get(path);

  return usedAssetPaths.has(path) || (sha !== undefined && branchFiles.get(path)?.sha === sha);
};

/**
 * Check whether the given change is one of the rewrites the CMS makes to other entries’ files along
 * with the entry, exactly as it writes them: see {@link getExpectedRewrites}.
 * @param {PathChange} pathChange Path change.
 * @param {object} context Context.
 * @param {Map<string, (string | null)[]>} context.rewrites Expected rewrites.
 * @param {Map<string, WorkflowFile>} context.branchFiles Files on the branch, keyed by path.
 * @returns {boolean} Result.
 */
export const isExpectedRewrite = ({ path, change }, { rewrites, branchFiles }) => {
  const texts = rewrites.get(path);

  if (!texts) {
    return false;
  }

  const text = branchFiles.get(path)?.text;

  return change === 'removed'
    ? texts.includes(null)
    : typeof text === 'string' && texts.includes(text);
};

/**
 * Get the paths of the companion files of the entry that the pull request can change: those of the
 * versions it was read with, which the editor shows, and those it may remove, which are where those
 * files were on the configured branch, or every published one when the entry is deleted. A change
 * to any other companion file has not been read, so it isn’t accounted for.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Unpublished entry being published.
 * @param {Entry | undefined} args.updatedEntry Published version of the entry.
 * @param {boolean} args.deletion Whether the entry is being deleted.
 * @returns {{ filePaths: Set<string>, removableFilePaths: Set<string> }} Paths.
 */
const getCompanionFilePaths = ({ entry, updatedEntry, deletion }) => {
  const { collectionName, companionFiles = [] } = entry.workflow;

  const publishedPaths =
    deletion && updatedEntry
      ? getCompanionFileEntries(collectionName, updatedEntry).flatMap(({ entry: file }) =>
          file ? getEntryPaths(file) : [],
        )
      : [];

  return {
    filePaths: new Set(
      companionFiles.flatMap(({ entry: file }) => (file ? getEntryPaths(file) : [])),
    ),
    removableFilePaths: new Set([
      ...companionFiles.flatMap(({ previousPaths }) => previousPaths),
      ...publishedPaths,
    ]),
  };
};

/**
 * Check whether a pull request moves its entry: a rename, or a move to another folder of a nested
 * collection, which takes the entries below it and the assets beside it along. Its location is
 * compared rather than its files, as dropping a locale’s file leaves the entry where it is.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {Entry | undefined} updatedEntry Published version of the entry.
 * @returns {boolean} Result.
 */
export const isMoved = (entry, updatedEntry) =>
  entry.workflow.status !== 'pending_deletion' &&
  !!updatedEntry &&
  updatedEntry.subPath !== entry.subPath;

/**
 * Find the changes in a pull request that the CMS doesn’t account for. The board shows an entry
 * and its assets, but publishing merges the whole pull request, so anything else on the branch —
 * code, workflows, configuration, another entry, a file in a media folder — would otherwise go
 * live without having been seen. What the CMS itself commits along with an entry is allowed: the
 * entry’s own files, as read from the pull request, and those of its published version, which it
 * can only remove, as a rename does — a file added or changed has to be one that’s been read, or
 * the change would go unseen; the assets the entry uses, which the editor shows, as long as their
 * type suits the field using them (see {@link getPublishableAssetPaths}), except for any file in
 * an `admin` or `cms` folder, where the CMS itself is served from; the companion files of the
 * entry (see
 * {@link getCompanionFilePaths}); in a collection storing assets with the entries, those of the
 * published entry, which are removed when it’s deleted, or moved as they are when it’s moved; the
 * files of the other entries the CMS rewrites along with it, exactly as it writes them (see
 * {@link getExpectedRewrites}); and the entries of other collections created or edited from a
 * Relation field of the entry, which the board lists on the entry’s card. The metadata files of the
 * assets in `.sveltia/media` follow their assets: removed or moved as is along with them, or
 * written or cleared for an asset the pull request uploads for the entry, e.g. the credit of a
 * stock photo. A
 * new one has to be new on the configured branch as well: one that has appeared there since would
 * be overwritten. An edited one can have its published files changed or removed, a locale turned
 * off removing one, and new ones added for a locale turned on, but not have a published file added:
 * that’s an entry that has appeared on the configured branch since. Nor is any entry file added or
 * changed with text the Review dialog doesn’t show: see {@link findHiddenTextPaths}. Nor one
 * whose canonical slug or sub path links it to other published files than it’s shown with: see
 * {@link findWronglyLinkedPaths}.
 *
 * The content of the files is that of the pull request as loaded, which is that of the commit the
 * merge is pinned to: see {@link verifyMergeState}.
 * @param {UnpublishedEntry} entry Unpublished entry being published.
 * @param {WorkflowChangedFile[]} files Files the pull request changes.
 * @returns {Promise<string[]>} Paths of the files that aren’t accounted for.
 */
export const findUnexpectedChanges = async (entry, files) => {
  const { collectionName, fileName, pullRequest } = entry.workflow;
  const collection = getCollection(collectionName);
  const updatedEntry = getUpdatedEntry(entry);
  const deletion = entry.workflow.status === 'pending_deletion';
  const currentPaths = getEntryPaths(entry);
  const updatedPaths = updatedEntry ? getEntryPaths(updatedEntry) : [];
  const branchFiles = new Map(pullRequest.files.map((file) => [file.path, file]));
  const { companions = [] } = entry.workflow;

  const companionPaths = new Set(
    companions.flatMap(({ entry: companion, edited }) => (edited ? [] : getEntryPaths(companion))),
  );

  const { filePaths, removableFilePaths } = getCompanionFilePaths({
    entry,
    updatedEntry,
    deletion,
  });

  // The files the edited entries have on the configured branch, which the pull request can only
  // change or remove: one it adds is an entry that has appeared there since, which would be
  // overwritten
  const { paths: editedPaths, publishedPaths: editedPublishedPaths } =
    getEditedCompanionPaths(companions);

  const editedCompanionPaths = new Set(editedPaths);
  // The files of the entry as read from the pull request, which can change them in any way. A
  // removal is listed with the published entry, so nothing in it has been read from the branch
  const readPaths = new Set([...(deletion ? [] : currentPaths), ...filePaths]);

  // The files that may only be removed otherwise, being known from the configured branch alone
  const removablePaths = new Set([
    ...currentPaths,
    ...updatedPaths,
    ...editedPublishedPaths,
    ...removableFilePaths,
  ]);

  const moved = isMoved(entry, updatedEntry);

  const rewrites = await getExpectedRewrites({
    entry,
    collection,
    updatedEntry,
    deletion,
    moved,
    branchFiles,
  });

  const deletedAssetPaths = new Set(
    deletion && updatedEntry
      ? getEntryRelativeAssets({ entry: updatedEntry, collectionName, fileName }).map(
          ({ path }) => path,
        )
      : [],
  );

  const pathChanges = getPathChanges(files).map((pathChange) => ({
    ...pathChange,
    kind: classifyPath(pathChange.path),
  }));

  const uploadedPaths = pathChanges
    .filter(({ change, kind }) => change !== 'removed' && kind?.type === 'asset')
    .map(({ path }) => path);

  // A translation’s folder can move without the entry, e.g. with the `slug_field` option
  const { removedPaths: movedAssetPaths, addedSHAs: movedAssetSHAs } =
    !deletion && updatedEntry
      ? getMovedAssets({ entry, collection, updatedEntry, uploadedPaths, branchFiles })
      : { removedPaths: new Set(), addedSHAs: new Map() };

  // A removal adds nothing, so it has no asset of its own to bring in
  const usedAssetPaths = deletion
    ? new Set()
    : await getPublishableAssetPaths(entry, companions, uploadedPaths);

  const hiddenTextPaths = await findHiddenTextPaths(
    entry,
    pathChanges.filter(({ change }) => change !== 'removed').map(({ path }) => path),
  );

  // A removal is listed with the published entry, so no file of it is shown from the branch
  const wronglyLinkedPaths = findWronglyLinkedPaths(
    [...(deletion ? [] : [entry]), ...companions.map((companion) => companion.entry)],
    files,
  );

  const assetContext = {
    deletedAssetPaths,
    movedAssetPaths,
    movedAssetSHAs,
    usedAssetPaths,
    branchFiles,
  };

  /**
   * Check whether the given change is one the CMS makes along with the entry.
   * @param {PathChange & { kind: ReturnType<typeof classifyPath> }} pathChange Path change.
   * @returns {boolean} Result.
   */
  const isExpected = ({ path, change, mode, kind }) => {
    // A file that’s still there after the merge has to be a regular one, whatever its path
    if (change !== 'removed' && !REGULAR_FILE_MODES.includes(/** @type {string} */ (mode))) {
      return false;
    }

    // The site can render what the CMS doesn’t show, whatever else accounts for the file
    if (change !== 'removed' && hiddenTextPaths.has(path)) {
      return false;
    }

    // Nor one shown with the files of another entry than it ends up with
    if (change !== 'removed' && wronglyLinkedPaths.has(path)) {
      return false;
    }

    if (readPaths.has(path) || (change === 'removed' && removablePaths.has(path))) {
      return true;
    }

    if (companionPaths.has(path)) {
      return change === 'added';
    }

    if (editedCompanionPaths.has(path)) {
      return change !== 'added' || !editedPublishedPaths.has(path);
    }

    if (!kind) {
      return false;
    }

    if (kind.type === 'assetMetadata') {
      return isExpectedMetadataChange({ path, change, mode }, assetContext);
    }

    if (kind.type === 'asset') {
      return isExpectedAssetChange({ path, change, mode }, assetContext);
    }

    return isExpectedRewrite({ path, change }, { rewrites, branchFiles });
  };

  // Content the CMS can’t show is refused, whatever else accounts for the file
  const unshownPaths = await findUnshownContentPaths(
    entry,
    pathChanges.filter(({ change }) => change !== 'removed').map(({ path }) => path),
  );

  return [
    ...new Set([
      ...pathChanges.filter((pathChange) => !isExpected(pathChange)).map(({ path }) => path),
      ...unshownPaths,
    ]),
  ];
};

/**
 * Get the reason to give for refusing to publish the given entry because of the given files. If
 * they are all SVG images the pull request adds or changes, which the entry displays, along with
 * their metadata files, allowing SVG images in the fields using them would let the entry through.
 * That’s likely an image an editor has uploaded, who can do something about it, while anything else
 * needs a developer.
 * @param {UnpublishedEntry} entry Unpublished entry being published.
 * @param {WorkflowChangedFile[]} files Files the pull request changes.
 * @param {string[]} paths Paths of the files that aren’t accounted for.
 * @returns {Promise<PublishRefusal['reason']>} Reason.
 */
const getRefusalReason = async (entry, files, paths) => {
  const pathChanges = new Map(
    getPathChanges(files).map((pathChange) => [pathChange.path, pathChange]),
  );

  const refusedPaths = new Set(paths);

  const onlySVGImages = paths.every((path) => {
    // Every refused path comes from the changes
    const pathChange = /** @type {PathChange} */ (pathChanges.get(path));

    // A metadata file follows its asset, as long as it’s a file the CMS could have written
    if (isAssetMetadataPath(path)) {
      return (
        refusedPaths.has(getAssetPathFromMetadataPath(path)) &&
        (pathChange.change === 'removed' ||
          REGULAR_FILE_MODES.includes(/** @type {string} */ (pathChange.mode)))
      );
    }

    return isSVG(path) && classifyPath(path)?.type === 'asset' && isAssetUpload(pathChange);
  });

  if (!onlySVGImages) {
    return 'other_changes';
  }

  const assetPaths = paths.filter((path) => !isAssetMetadataPath(path));
  const companions = entry.workflow.companions ?? [];
  const displayedPaths = await getDisplayedAssetPaths(entry, companions, assetPaths);

  return displayedPaths.size === assetPaths.length ? 'svg_images' : 'other_changes';
};

/**
 * Check that the given pull request can be merged as the entry the CMS has shown, apart from the
 * files returned. It has to go to the configured branch from a branch of the configured repository,
 * its branch has to point at the commit the entry was loaded or saved at, and every file it changes
 * has to be accounted for by
 * {@link findUnexpectedChanges}, or be left as it is by the merge: a file the pull request has the
 * same as the configured branch already does publishes nothing. That’s the case of the reference
 * rewrite every pull request of a selection deleted at once carries, once the first of them has
 * been published. A file found on neither is only left alone if the pull request removes it:
 * otherwise, the lookup has failed, e.g. for a name that isn’t valid UTF-8.
 * @param {UnpublishedEntry} entry Unpublished entry being published.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @param {WorkflowBackendService['fetchUnchangedPaths']} fetchUnchangedPaths Function to find the
 * files that are the same at the head commit as on the configured branch, and those missing from
 * both.
 * @returns {Promise<string[]>} Paths of the files that aren’t accounted for.
 * @throws {Error} A `PUBLISH_REFUSED` error when the pull request can’t be merged, whatever its
 * files are.
 */
export const findRefusedPaths = async (entry, state, fetchUnchangedPaths) => {
  const { headSHA } = entry.workflow.pullRequest;

  assertMergeable(entry.workflow.pullRequest, state);

  const unexpected = await findUnexpectedChanges(entry, state.files);

  if (!unexpected.length) {
    return [];
  }

  // `assertMergeable()` has thrown if there is no head
  const { identical, missing } = await fetchUnchangedPaths({
    headSHA: /** @type {string} */ (headSHA),
    paths: unexpected,
  });

  const keptPaths = new Set(
    getPathChanges(state.files)
      .filter(({ change }) => change !== 'removed')
      .map(({ path }) => path),
  );

  const unchanged = new Set([...identical, ...missing.filter((path) => !keptPaths.has(path))]);

  // The API has put a replacement character in place of what isn’t valid UTF-8 in a name, so the
  // lookup by that name can have found another file
  return unexpected.filter((path) => path.includes('\uFFFD') || !unchanged.has(path));
};

/**
 * Create the error for a pull request holding files that aren’t accounted for.
 * @param {UnpublishedEntry} entry Unpublished entry being published.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @param {string[]} paths Paths of the files.
 * @returns {Promise<Error>} A `PUBLISH_REFUSED` error.
 */
export const createChangesRefusal = async (entry, state, paths) =>
  createRefusal({ reason: await getRefusalReason(entry, state.files, paths), paths });

/**
 * Check that the given pull request can be merged as the entry the CMS has shown, and holds nothing
 * else: see {@link findRefusedPaths}.
 * @param {UnpublishedEntry} entry Unpublished entry being published.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @param {WorkflowBackendService['fetchUnchangedPaths']} fetchUnchangedPaths See
 * {@link findRefusedPaths}.
 * @throws {Error} A `PUBLISH_REFUSED` error when the pull request can’t be merged.
 */
export const verifyMergeState = async (entry, state, fetchUnchangedPaths) => {
  const paths = await findRefusedPaths(entry, state, fetchUnchangedPaths);

  if (paths.length) {
    throw await createChangesRefusal(entry, state, paths);
  }
};

/**
 * Check that the given entry is the version of it the user has reviewed. The pull requests are read
 * again from time to time, so the entry in the store can carry a commit pushed since the editor or
 * the confirmation dialog was opened; merging that one would take content along that nobody has
 * seen. Nor can the files read at that commit vouch for the reviewed one, should the branch go back
 * to it: {@link verifyMergeState} compares the pull request with them. So the publish is refused,
 * and the user is asked to review the latest version first.
 * @param {UnpublishedEntry} entry Entry from the store.
 * @param {string | undefined} headSHA Head commit the user has reviewed. `undefined` if the user
 * hasn’t seen any version of the pull request, e.g. when the editor was opened before it existed,
 * which has the publish refused as well.
 * @throws {Error} A `PUBLISH_REFUSED` error when the entry is another version.
 */
export const checkReviewedHead = (entry, headSHA) => {
  if (entry.workflow.pullRequest.headSHA !== headSHA) {
    throw createEntryChangedRefusal();
  }
};
