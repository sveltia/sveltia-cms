import { _, locale as appLocale } from '@sveltia/i18n';

import { callEventHooks } from '$lib/services/api/events';
import { getAdditions } from '$lib/services/app/additions';
import { createUpdateToast } from '$lib/services/app/update-toast';
import { collectImagePropertyChanges } from '$lib/services/assets/data/image-properties';
import { getImageReplacements } from '$lib/services/assets/data/image-references';
import { backend } from '$lib/services/backends';
import { isCommitCancelled } from '$lib/services/backends/commit-prompt';
import { isPublishingCommit } from '$lib/services/backends/git/shared/integration';
import { ensureVerifiedSession } from '$lib/services/backends/offline-session';
import { tryCheckForRemoteChanges } from '$lib/services/backends/remote-check';
import { saveChanges } from '$lib/services/backends/save';
import { getReadonlyMessage, isDraftReadonly } from '$lib/services/config/readonly';
import { allEntries } from '$lib/services/contents';
import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
import { countEntries } from '$lib/services/contents/collection/companions';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';
import { hasNestedEntries } from '$lib/services/contents/collection/nested';
import { isDraftModified } from '$lib/services/contents/draft';
import { getDraftAssetMetadataChanges } from '$lib/services/contents/draft/asset-metadata';
import { cancelBackup } from '$lib/services/contents/draft/backup';
import { getBackupSlug } from '$lib/services/contents/draft/backup/keys';
import { deleteBackup } from '$lib/services/contents/draft/backup/storage';
import { getSavingFileDraft } from '$lib/services/contents/draft/companion-locales';
import { getFileDrafts } from '$lib/services/contents/draft/file-drafts';
import {
  getNewPendingEntriesByCollection,
  getReferencedEditedEntries,
  getReferencedPendingEntries,
} from '$lib/services/contents/draft/pending-entries';
import { buildEntryAssetMoveChanges } from '$lib/services/contents/draft/save/asset-move';
import {
  createSavingEntryData,
  preparePendingEntryCommit,
  removeDisabledLocales,
} from '$lib/services/contents/draft/save/changes';
import {
  buildCompanionFileChanges,
  getCompanionDraftsToSave,
  getCompanionDraftsToWrite,
  isMainFileMovedBySlugField,
  prepareEntryFiles,
} from '$lib/services/contents/draft/save/companion-files';
import { detectEntryConflict } from '$lib/services/contents/draft/save/conflict';
import { updateImagesInSavingEntry } from '$lib/services/contents/draft/save/image-properties';
import { buildReferenceChanges } from '$lib/services/contents/draft/save/reference-changes';
import { assignSaveTimeValues } from '$lib/services/contents/draft/save/save-time';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import { updateComputedValues } from '$lib/services/contents/draft/update/compute';
import { isRequiredEnforced } from '$lib/services/contents/draft/validate/required';
import { validateAndRevealErrors } from '$lib/services/contents/draft/validate/reveal';
import { getEntryKey } from '$lib/services/contents/entry/entry-key';
import { clearEntryHistoryCache } from '$lib/services/contents/entry/history';
import { createOwnLinkUpdater } from '$lib/services/contents/entry/links/update';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { compareWithLatest } from '$lib/services/contents/fields/relation/quick-add/host';
import { getListFormatter } from '$lib/services/contents/i18n';
import { isNetworkError } from '$lib/services/utils/networking';
import {
  getUnpublishedEntryByDraft,
  isOrphanedForkDraft,
  isWorkflowDraft,
} from '$lib/services/workflow';
import { detectWorkflowConflict } from '$lib/services/workflow/conflict';
import { getEntryPullRequest } from '$lib/services/workflow/entry-pull-request';
import { getExternallyReviewedChanges } from '$lib/services/workflow/external-review';
import { buildRenameChanges, saveWorkflowChanges } from '$lib/services/workflow/operations';

/**
 * @import {
 * Asset,
 * ChangeResults,
 * CommitOptions,
 * Entry,
 * EntryDraft,
 * EntrySlugVariants,
 * FileChange,
 * InternalCollection,
 * InternalCollectionFile,
 * PendingEntry,
 * } from '$lib/types/private';
 * @import { ImageReplacement } from '$lib/services/assets/data/image-references';
 * @import { EntryAssetMovePlan } from '$lib/services/contents/draft/save/asset-move';
 * @import { PreparedEntryFiles } from '$lib/services/contents/draft/save/companion-files';
 * @import { EntryConflict } from '$lib/services/contents/draft/save/conflict';
 */

/**
 * Tell the user the entry has been saved, and whether it’s being published. What the commit is
 * expected to do is recorded by {@link saveChanges}, which every commit to the branch goes through.
 * @param {object} args Arguments.
 * @param {boolean} args.useWorkflow Whether the changes went to a pull request rather than the
 * configured branch.
 * @param {boolean | undefined} args.skipCI Whether to disable automatic deployments for the change.
 * @param {number} args.count Number of entries saved, including any entry rewritten to keep its
 * references to the saved entry, or the properties of a replaced image, up to date.
 */
const updateStores = ({ useWorkflow, skipCI, count }) => {
  contentUpdatesToast.current = createUpdateToast({
    saved: true,
    // With Editorial Workflow, changes go to a pull request, so nothing is published yet
    published: !useWorkflow && isPublishingCommit({ skipCI }),
    count,
  });
};

/**
 * Log an unexpected error that stops the save, and wrap it for the user to be told. The error is
 * returned rather than thrown, so the caller’s `throw` shows that nothing follows it.
 * @param {unknown} ex Original error.
 * @returns {Error} A `saving_failed` error, with the original error as its `cause`.
 */
const logSavingFailure = (ex) => {
  // eslint-disable-next-line no-console
  console.error(ex);

  return new Error('saving_failed', { cause: ex });
};

/**
 * Take a step of the save that works something out.
 * @template T
 * @param {() => Promise<T>} step Function taking the step.
 * @returns {Promise<T>} What the function returns.
 * @throws {Error} A `saving_failed` error when the step fails, with the original error as its
 * `cause`.
 */
const takeSavingStep = async (step) => {
  try {
    return await step();
  } catch (ex) {
    throw logSavingFailure(ex);
  }
};

/**
 * Get the function updating the links in what is saved to the pages that go to another URL with the
 * save, which can be that of the entry itself.
 * @param {EntryDraft} draft Draft being saved.
 * @param {Entry} savingEntry Entry being saved.
 * @returns {ReturnType<typeof createOwnLinkUpdater>} Updater.
 */
const getLinkUpdater = ({ collection, collectionFile, originalEntry }, savingEntry) =>
  createOwnLinkUpdater({ collection, collectionFile, originalEntry, savingEntry });

/**
 * Work out the file changes for saving the entry draft, including those of the entries and assets
 * the save takes along. An entry file that can’t be formatted, e.g. in a custom format registered
 * without a formatter, fails the save rather than being written empty.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {EntrySlugVariants} args.slugs Entry slugs.
 * @param {boolean} args.useWorkflow Whether the changes go to a pull request rather than the
 * configured branch.
 * @param {boolean} args.recreate Whether to write the entry anew, because someone else has deleted
 * it since the draft was opened. See {@link createSavingEntryData}.
 * @param {ImageReplacement[]} args.otherReplacements Images replaced in the pending entries saved
 * along with the entry.
 * @param {boolean} args.directPublish Whether the save publishes the entry without a pull request.
 * @param {Entry[]} args.pendingEntries Pending entries saved along with the entry.
 * @param {PreparedEntryFiles} [args.prepared] Data prepared for every file of an entry with
 * companion files to be written.
 * @returns {Promise<{ savingEntry: Entry, plannedEntry: Entry, changes: FileChange[],
 * savingAssets: Asset[], cascadeEntries: Entry[], movedEntries: Entry[], revertedIds?: string[],
 * updatedByHooks: boolean }>} Saving entry, the same entry with the disabled locales, file
 * changes, assets, the other entries rewritten in the same commit, and whether the event hooks have
 * updated the content.
 * @throws {Error} A `saving_failed` error when the changes could not be worked out, with the
 * original error as its `cause`, so the message can be shown to the user.
 */
const buildChanges = async ({
  draft,
  pendingEntries,
  slugs,
  useWorkflow,
  recreate,
  otherReplacements,
  directPublish,
  prepared,
}) => {
  const { collection, originalEntry } = draft;

  try {
    const { savingEntry, changes, savingAssets, updatedByHooks } = await createSavingEntryData({
      draft,
      slugs,
      recreate,
      otherReplacements,
      directPublish,
      /**
       * Update the links in the entry.
       * @param {Entry} entry Entry.
       * @returns {Entry} Updated entry.
       */
      updateLinks: (entry) => getLinkUpdater(draft, entry).update(entry, [draft]),
      ...(prepared ? { prepared: prepared.main, assetMovePlan: prepared.assetMovePlan } : {}),
    });

    const replacements = [...getImageReplacements({ changes, savingAssets }), ...otherReplacements];

    /**
     * Update the images in another entry rewritten in the same commit whose files are replaced. In
     * a pull request, such an entry has to hold nothing but the rewrite, or publishing it would be
     * refused: see `findUnexpectedChanges()`.
     * @param {Entry} entry Entry.
     * @param {InternalCollection} entryCollection Collection the entry belongs to.
     * @param {InternalCollectionFile} [entryCollectionFile] Collection file, if any.
     * @returns {Promise<Entry>} Updated copy, or the same entry if there’s nothing to update.
     */
    const updateEntry = async (entry, entryCollection, entryCollectionFile) =>
      useWorkflow
        ? entry
        : updateImagesInSavingEntry({
            replacements,
            entry,
            collectionName: entryCollection.name,
            fileName: entryCollectionFile?.name,
          });

    const referenceArgs = {
      collection,
      collectionFile: draft.collectionFile,
      originalEntry,
      savingEntry,
      updateEntry,
    };

    const hasPullRequest = !!getEntryPullRequest(originalEntry);

    // A rename made again in a pull request is worked out from the published version instead
    const renamed =
      useWorkflow && hasPullRequest
        ? await buildRenameChanges({ ...referenceArgs, changes, pendingEntries })
        : undefined;

    const {
      changes: referenceChanges,
      cascadeEntries,
      movedEntries,
    } = renamed ??
    (await buildReferenceChanges({
      ...referenceArgs,
      // Otherwise, there’s no published page to link to, or its URL doesn’t change this time
      updateLinks: !hasPullRequest,
      excludeLinkIds: pendingEntries.map(({ id }) => id),
    }));

    changes.push(...referenceChanges);

    return {
      // The locales turned off have served their purpose in the change plan, deleting their files
      savingEntry: removeDisabledLocales(savingEntry),
      // Their paths are still needed to move the assets
      plannedEntry: savingEntry,
      changes,
      savingAssets,
      cascadeEntries,
      movedEntries,
      revertedIds: renamed?.revertedIds,
      updatedByHooks,
    };
  } catch (ex) {
    throw logSavingFailure(ex);
  }
};

/**
 * Work out the changes moving the assets stored next to the entry’s files to their new folders, as
 * the assets belong to the entry. An entry someone else has deleted has taken its assets along, so
 * there’s nothing left to move.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {boolean} args.recreate Whether the entry is written anew.
 * @param {Entry} args.savingEntry Entry to save, with the disabled locales.
 * @param {FileChange[]} args.changes Changes collected so far.
 * @param {EntryAssetMovePlan} [args.plan] Plan made beforehand for an entry with companion files.
 * @returns {Promise<{ changes: FileChange[], savingAssets: Asset[] }>} Changes and assets.
 * @throws {Error} A `saving_failed` error when the changes could not be worked out, with the
 * original error as its `cause`.
 */
const buildAssetChanges = ({ draft, recreate, savingEntry, changes, plan }) => {
  const { collection, fileName, originalEntry } = draft;

  return takeSavingStep(() =>
    buildEntryAssetMoveChanges({
      collection,
      fileName,
      originalEntry: recreate ? undefined : originalEntry,
      savingEntry,
      changes,
      ...(plan ? { plan } : {}),
    }),
  );
};

/**
 * Prepare every file of the entry, if it has any companion files to be saved.
 * @param {Parameters<typeof prepareEntryFiles>[0]} args Arguments.
 * @returns {Promise<PreparedEntryFiles | undefined>} Prepared data, or `undefined` if only the main
 * file is to be saved.
 * @throws {Error} A `saving_failed` error when a file could not be prepared, with the original
 * error as its `cause`.
 */
const prepareFiles = async (args) =>
  args.fileDrafts.length ? takeSavingStep(() => prepareEntryFiles(args)) : undefined;

/**
 * Work out the file changes of the companion files, if the entry has any to be saved.
 * @param {Omit<Parameters<typeof buildCompanionFileChanges>[0], 'prepared'> & {
 * prepared: PreparedEntryFiles | undefined }} args Arguments.
 * @returns {ReturnType<typeof buildCompanionFileChanges>} File changes, files to save and entries
 * of the companion files.
 * @throws {Error} A `saving_failed` error when the changes could not be worked out, with the
 * original error as its `cause`.
 */
const buildCompanionChanges = async ({ prepared, ...args }) =>
  prepared
    ? takeSavingStep(() => buildCompanionFileChanges({ ...args, prepared }))
    : { changes: [], savingAssets: [], savingEntries: [] };

/**
 * Add the changes to the list, leaving out any file already changed, e.g. the metadata of an asset
 * used by more than one file of the entry.
 * @param {FileChange[]} changes Changes, modified in place.
 * @param {FileChange[]} newChanges Changes to add.
 */
const addChanges = (changes, newChanges) => {
  const paths = new Set(changes.map(({ path }) => path));

  changes.push(...newChanges.filter(({ path }) => !paths.has(path)));
};

/**
 * Make sure no one else has changed the existing entries edited from a Relation field since the
 * edits were made, which saving them would undo. With Editorial Workflow, an entry an earlier save
 * has changed in the pull request is compared with its version there. Unlike the entry being
 * edited, such an entry can’t be saved over the change: its edits are only reviewed in the
 * quick-add dialog, which picks up the latest version of the entry when it’s opened again.
 * @param {EntryDraft} draft Draft to save.
 * @param {object} options Options.
 * @param {boolean} options.remoteChecked Whether the repository has just been checked for changes,
 * which then isn’t done again.
 * @throws {Error} A `saving_failed` error naming the entry that has been changed or deleted.
 */
const checkPendingEntryConflicts = async (draft, { remoteChecked }) => {
  // The entries are only read, so they’re not copied
  const editedEntries = getFileDrafts(draft).flatMap(({ draft: fileDraft }) =>
    getReferencedEditedEntries(fileDraft),
  );

  if (!editedEntries.length) {
    return;
  }

  if (!remoteChecked) {
    await tryCheckForRemoteChanges();
  }

  // eslint-disable-next-line no-restricted-syntax
  for (const { collectionName, entry, baseEntry } of editedEntries) {
    const conflict = compareWithLatest(draft, /** @type {Entry} */ (baseEntry));

    if (conflict) {
      const collection = /** @type {InternalCollection} */ (getCollection(collectionName));
      const name = getEntrySummary(collection, entry);

      // A deleted entry can’t be edited again, so it has to be deselected instead
      throw new Error('saving_failed', {
        cause: new Error(
          _(
            conflict.type === 'deleted'
              ? 'relation_field.edit_deleted'
              : 'relation_field.edit_conflict',
            { values: { name } },
          ),
        ),
      });
    }
  }
};

/**
 * Make sure the entry draft can be saved: it’s editable, its values are valid, and no one else has
 * changed the entry since the draft was opened, unless the user has said to save over it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {boolean} args.useWorkflow Whether the changes go to a pull request rather than the
 * configured branch.
 * @param {boolean} args.overwrite Whether to save even if someone else has changed the entry.
 * @param {boolean} args.publish Whether the entry is published along with the save, in which case
 * its required fields have to be filled in, even if it’s a workflow draft.
 * @returns {Promise<EntryConflict | undefined>} Conflict found, if any, which the save overwrites.
 * @throws {Error} When the entry is read-only, comes from a contributor’s pull request that is no
 * longer open, could not be validated, or would overwrite someone else’s change.
 */
const checkSavable = async ({ draft, useWorkflow, overwrite, publish }) => {
  // The editor offers no way to save a read-only entry, but make sure nothing is written anyway
  if (isDraftReadonly(draft)) {
    const { collection, collectionFile } = draft;

    throw new Error('saving_failed', {
      cause: new Error(getReadonlyMessage('entry', { collection, collectionFile })),
    });
  }

  if (isOrphanedForkDraft(draft)) {
    throw new Error('saving_failed', { cause: new Error(_('workflow.fork_entry_gone')) });
  }

  // Wait for what was just typed to reach the draft first. Otherwise a save right after typing
  // would validate the field’s previous value, e.g. an empty required field, and the error would
  // clear itself moments later
  const enforceRequired = publish || isRequiredEnforced(draft);

  if (!(await validateAndRevealErrors({ draft, enforceRequired }))) {
    throw new Error('validation_failed');
  }

  // With a session started offline, the draft has been made from cached content, so the conflict
  // check below has to wait for the latest version
  await ensureVerifiedSession();

  // Bring the site data up to date before the changes are worked out from it, and refuse to save
  // over someone else’s change to this entry unless the user has said so. A workflow draft with a
  // pull request is compared with its own branch instead of the configured one: the branch is named
  // after the entry, not the editor, so a colleague working on the same entry writes to it too
  const conflict = useWorkflow
    ? await detectWorkflowConflict(draft)
    : await detectEntryConflict(draft);

  if (conflict && !overwrite) {
    throw new Error('save_conflict', { cause: conflict });
  }

  // The repository has been checked for an existing entry, except when it has only been compared
  // with its pull request’s branch
  const { originalEntry } = draft;

  await checkPendingEntryConflicts(draft, {
    remoteChecked:
      !draft.isNew && !!originalEntry && !(useWorkflow && getEntryPullRequest(originalEntry)),
  });

  return conflict;
};

/**
 * Prepare the commit of the entries created from a Relation field that the entry draft refers to.
 * They go into the same commit as the entry referring to them, so neither can end up without the
 * other.
 * @param {object} args Arguments.
 * @param {PendingEntry[]} args.referencedEntries Pending entries the draft refers to.
 * @param {ImageReplacement[]} args.replacements Images replaced in the entry draft.
 * @param {boolean} args.directPublish Whether the save publishes the entries without a pull
 * request.
 * @param {(entry: Entry) => Entry} args.updateLinks Function updating the links in an entry to the
 * pages that go to another URL with the save.
 * @returns {Promise<PendingEntry[]>} Pending entries, with their file changes and assets.
 * @throws {Error} A `saving_failed` error when an entry could not be prepared, with the original
 * error as its `cause`.
 */
const preparePendingEntries = async ({ referencedEntries, replacements, ...options }) => {
  /** @type {PendingEntry[]} */
  const pendingEntries = [];

  try {
    // Call the `preSave` and `prePublish` event hooks one entry after another, like for the hooks
    // of a single entry
    // eslint-disable-next-line no-restricted-syntax
    for (const pendingEntry of referencedEntries) {
      const otherReplacements = [
        ...replacements,
        ...referencedEntries
          .filter((other) => other !== pendingEntry)
          .flatMap(getImageReplacements),
      ];

      pendingEntries.push(
        // eslint-disable-next-line no-await-in-loop
        await preparePendingEntryCommit(pendingEntry, { ...options, otherReplacements }),
      );
    }
  } catch (ex) {
    throw logSavingFailure(ex);
  }

  return pendingEntries;
};

/**
 * Collect the changes to the other entries using an image that a file selected in the draft
 * replaces, so the size and other properties saved along with the image follow the new file. With
 * Editorial Workflow, the other entries are left alone, as they have nothing to do with the pull
 * request.
 * @param {object} args Arguments.
 * @param {boolean} args.useWorkflow Whether the changes go to a pull request rather than the
 * configured branch.
 * @param {FileChange[]} args.changes Changes collected so far.
 * @param {Asset[]} args.savingAssets Assets to save.
 * @param {Entry[]} args.savingEntries Entries to save, which are left alone as well.
 * @returns {Promise<{ changes: FileChange[], savingEntries: Entry[] }>} Changes, and the other
 * entries to be saved.
 * @throws {Error} A `saving_failed` error when the changes could not be worked out, with the
 * original error as its `cause`.
 */
const collectReplacedImageChanges = async ({
  useWorkflow,
  changes,
  savingAssets,
  savingEntries,
}) => {
  if (useWorkflow) {
    return { changes: [], savingEntries: [] };
  }

  try {
    return await collectImagePropertyChanges(getImageReplacements({ changes, savingAssets }), {
      savingEntries,
    });
  } catch (ex) {
    throw logSavingFailure(ex);
  }
};

/**
 * Make sure a commit that publishes the entry straight to the configured branch doesn’t also change
 * files of a collection reviewed on the Git service with the `external_review` option, e.g. the
 * entries referencing a renamed entry, which would skip their review. A pull request has the same
 * check when it’s published.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {FileChange[]} args.changes All the file changes of the commit.
 * @param {Entry} args.savingEntry Entry to save.
 * @throws {Error} A `saving_failed` error naming the collections.
 */
const checkDirectPublish = ({ draft, changes, savingEntry }) => {
  const { collectionName, originalEntry } = draft;

  const names = getExternallyReviewedChanges({
    changes,
    ownName: collectionName,
    ownPaths: [savingEntry, originalEntry].flatMap((entry) => (entry ? getEntryPaths(entry) : [])),
  });

  if (!names.length) {
    return;
  }

  const collections = getListFormatter(/** @type {string} */ (appLocale.current), {
    style: 'long',
  }).format(
    names.map((name) =>
      getCollectionLabel(/** @type {InternalCollection} */ (getCollection(name))),
    ),
  );

  throw new Error('saving_failed', {
    cause: new Error(
      _('workflow.publish_changes_reviewed_externally', {
        values: {
          count: names.length,
          collections,
          service: backend.current?.repository?.label ?? '',
        },
      }),
    ),
  });
};

/**
 * Commit the file changes, to a pull request or the configured branch.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {boolean} args.useWorkflow Whether the changes go to a pull request rather than the
 * configured branch.
 * @param {FileChange[]} args.changes File changes.
 * @param {Entry} args.savingEntry Entry to save.
 * @param {boolean} args.writeMain Whether the main file of the entry is written.
 * @param {{ collectionName: string, entry: Entry }[]} args.companionEntries Entries of the
 * companion files, each with its companion collection.
 * @param {Entry[]} args.otherSavingEntries Other entries rewritten or created in the same commit.
 * @param {PendingEntry[]} args.pendingEntries Entries created from a Relation field, among the
 * other entries. With Editorial Workflow, they ride along in the entry’s pull request.
 * @param {Entry[]} args.rewrittenEntries Entries rewritten to refer to the entry or moved along
 * with it, among the other entries.
 * @param {string[]} [args.revertedIds] IDs of the entries put back to their published version.
 * @param {Asset[]} args.savingAssets Assets to save.
 * @param {CommitOptions} args.options Commit options.
 * @returns {Promise<ChangeResults>} Results.
 * @throws {Error} A `saving_failed` error when the changes could not be saved, with the original
 * error as its `cause`, or the cancellation error when the user has cancelled the commit.
 */
const commitChanges = async ({
  draft,
  useWorkflow,
  changes,
  savingEntry,
  writeMain,
  companionEntries,
  otherSavingEntries,
  pendingEntries,
  rewrittenEntries,
  revertedIds,
  savingAssets,
  options,
}) => {
  const { collection, collectionName, fileName, originalEntry } = draft;

  try {
    return useWorkflow
      ? await saveWorkflowChanges({
          changes,
          savingEntry,
          savingAssets,
          options,
          collectionName,
          fileName,
          // An entry in a nested collection goes by its path within the collection folder, so it
          // doesn’t take the branch of another with the same file name
          slug: hasNestedEntries(collection) ? savingEntry.subPath : savingEntry.slug,
          originalEntry,
          keepMain: !writeMain,
          companionEntries,
          rewrittenEntries,
          revertedIds,
          companions: pendingEntries.map(({ collectionName: name, entry, baseEntry }) => ({
            collectionName: name,
            entry,
            // A new entry an earlier save has committed to the pull request can be edited again
            // too, but it’s still a new one
            ...(baseEntry && allEntries.current.some(({ id }) => id === entry.id)
              ? { edited: true }
              : {}),
          })),
        })
      : await saveChanges({
          changes,
          savingEntries: [
            ...(writeMain ? [savingEntry] : []),
            // A companion file whose every locale is deleted has no entry left
            ...companionEntries.flatMap(({ entry }) =>
              Object.keys(entry.locales).length ? [entry] : [],
            ),
            ...otherSavingEntries,
          ],
          savingAssets,
          options,
        });
  } catch (/** @type {any} */ ex) {
    // Nothing has been saved if the user has cancelled the commit, which is not a failure
    if (isCommitCancelled(ex)) {
      throw ex;
    }

    // eslint-disable-next-line no-console
    console.error(ex.cause ?? ex);

    throw new Error('saving_failed', { cause: isNetworkError(ex) ? ex : (ex.cause ?? ex) });
  }
};

/**
 * Clean up after the entry draft has been saved: delete its backup, call the `postSave` event
 * hooks, and the `postPublish` ones if the save has published the entry, and tell the user.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Saved draft.
 * @param {Entry} args.savingEntry Saved entry.
 * @param {PendingEntry[]} args.pendingEntries Entries created from a Relation field, saved along.
 * @param {boolean} args.useWorkflow Whether the changes went to a pull request.
 * @param {boolean | undefined} args.skipCI Whether automatic deployments were disabled.
 * @param {number} args.count Number of entries saved.
 * @param {boolean} args.directPublish Whether the save has published the entries without a pull
 * request.
 */
const finishSave = async ({
  draft,
  savingEntry,
  pendingEntries,
  useWorkflow,
  skipCI,
  count,
  directPublish,
}) => {
  const { isNew, collection, collectionName, originalEntry } = draft;

  // Delete the backup as soon as the changes are saved. A dev server that watches the content files
  // may reload the page right after they’re written, e.g. Eleventy, and a backup that outlives the
  // save would then offer to restore a draft that has already been saved. The changes are saved
  // already, so a backup that can’t be deleted doesn’t fail the save. The backup is stored under
  // the path the entry had when it was opened, which a rename leaves behind. A backup scheduled for
  // a change made just before the save is dropped as well: the editor may stay open on the saved
  // draft for a while, e.g. while asking whether to send it for review, and the backup made then
  // would take the place of the one deleted here and be offered the next time the entry is opened
  cancelBackup();

  try {
    await deleteBackup(collectionName, getBackupSlug(draft));
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);
  }

  /**
   * Call the event hooks that follow the commit, for the entry and then the pending entries.
   * @param {'postSave' | 'postPublish'} type Type of event.
   */
  const callAfterCommitHooks = async (type) => {
    await callEventHooks({
      type,
      entry: savingEntry,
      collection,
      collectionFile: draft.collectionFile,
      isNew,
    });

    await Promise.all(
      pendingEntries.map(({ collectionName: pendingCollectionName, entry, baseEntry }) =>
        callEventHooks({
          type,
          entry,
          collection: /** @type {InternalCollection} */ (getCollection(pendingCollectionName)),
          isNew: !baseEntry,
        }),
      ),
    );
  };

  await callAfterCommitHooks('postSave');

  if (directPublish) {
    await callAfterCommitHooks('postPublish');
  }

  updateStores({ useWorkflow, skipCI, count });

  [originalEntry, ...pendingEntries.map(({ baseEntry }) => baseEntry)].forEach((entry) => {
    if (entry) {
      clearEntryHistoryCache(entry.id);
    }
  });

  // Comments kept by Sveltia CMS Additions follow an entry whose slug or path has changed. It runs
  // in the background, as the save is done
  if (originalEntry && originalEntry.subPath !== savingEntry.subPath) {
    getAdditions()?.moveEntryConversation(
      getEntryKey(collectionName, originalEntry.subPath),
      getEntryKey(collectionName, savingEntry.subPath),
    );
  }
};

/**
 * Check whether the main file is to be written. The one of an entry with companion files is left as
 * it is when only they have changed. A pull request can’t be saved to without a change, so the main
 * file is written again then.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {EntryDraft[]} args.companionDrafts Companion file drafts that have been changed.
 * @param {boolean} args.useWorkflow Whether the changes go to a pull request.
 * @param {boolean} args.recreate Whether the entry is written anew.
 * @returns {boolean} Result.
 */
const isMainFileToSave = ({ draft, companionDrafts, useWorkflow, recreate }) =>
  draft.isNew ||
  recreate ||
  !draft.companionFiles ||
  (useWorkflow && !companionDrafts.length) ||
  isDraftModified(draft) ||
  (!!companionDrafts.length && isMainFileMovedBySlugField(draft));

/**
 * Assign the values only known once an entry is saved, e.g. an auto-increment number, to the drafts
 * of the files that have been changed.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {EntryDraft[]} args.companionDrafts Companion file drafts that have been changed.
 * @param {boolean} args.saveMain Whether the main file is to be written.
 */
const assignValues = ({ draft, companionDrafts, saveMain }) => {
  companionDrafts.forEach((fileDraft) => {
    assignSaveTimeValues(fileDraft, 0);
    updateComputedValues(fileDraft, { saving: true });
  });

  // The entries added to the same collection from a Relation field have already taken the orders
  // and numbers after the highest ones, so the new entry comes after them
  if (saveMain) {
    assignSaveTimeValues(
      draft,
      getNewPendingEntriesByCollection(draft, draft.collectionName).length,
    );
    // The values are copied for the save right away, while the Compute fields are otherwise only
    // resolved again by the editor later, so resolve them now: one can refer to a value assigned
    // above, e.g. `INV-{{fields.number}}` with an auto-increment `number`. The date and author in
    // an existing entry are also updated only now
    updateComputedValues(draft, { saving: true });
  }
};

/**
 * Everything a save commits.
 * @typedef {object} SavePlan
 * @property {Entry} savingEntry Entry to save.
 * @property {boolean} writeMain Whether the main file of the entry is written.
 * @property {FileChange[]} changes File changes.
 * @property {Asset[]} savingAssets Assets to save.
 * @property {{ collectionName: string, entry: Entry }[]} companionEntries Entries of the companion
 * files, each with its companion collection.
 * @property {PendingEntry[]} pendingEntries Entries created from a Relation field.
 * @property {string[]} deletedEntryIds IDs of the companion entries whose files are all deleted.
 * @property {Entry[]} otherSavingEntries Other entries rewritten or created in the same commit,
 * the pending ones included.
 * @property {Entry[]} rewrittenEntries Entries rewritten to refer to the entry or moved along with
 * it, among the other entries.
 * @property {string[]} [revertedIds] IDs of the entries in the pull request that have been put back
 * to their published version, as the rename that rewrote them has been undone.
 */

/**
 * Work out everything the save commits: the files of the entry, and the other entries and assets
 * that go along with it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {boolean} args.useWorkflow Whether the changes go to a pull request.
 * @param {boolean} args.recreate Whether the entry is written anew.
 * @param {boolean} args.directPublish Whether the save publishes the entry without a pull request.
 * @returns {Promise<SavePlan>} What to commit.
 */
const planSave = async ({ draft, useWorkflow, recreate, directPublish }) => {
  const companionDrafts = getCompanionDraftsToSave(draft);
  const saveMain = isMainFileToSave({ draft, companionDrafts, useWorkflow, recreate });

  assignValues({ draft, companionDrafts, saveMain });

  const slugs = getSlugs({ draft });

  // The same entry can be referred to from more than one file
  const referencedEntries = [
    ...new Map(
      [draft, ...companionDrafts.map((fileDraft) => getSavingFileDraft({ draft, fileDraft }))]
        .flatMap(getReferencedPendingEntries)
        .map((pendingEntry) => [pendingEntry.entry.id, pendingEntry]),
    ).values(),
  ];

  const fileDrafts = getCompanionDraftsToWrite({ draft, slugs, recreate });
  const prepared = await prepareFiles({ draft, fileDrafts, slugs, recreate });

  const main = await buildChanges({
    draft,
    pendingEntries: referencedEntries.map(({ entry }) => entry),
    slugs,
    useWorkflow,
    recreate,
    otherReplacements: referencedEntries.flatMap(getImageReplacements),
    directPublish,
    prepared,
  });

  const writeMain = saveMain || main.updatedByHooks;
  const { savingEntry } = main;
  // Nothing of the main file is committed when it’s left as it is
  const changes = writeMain ? main.changes : [];
  const savingAssets = writeMain ? main.savingAssets : [];
  const cascadeEntries = writeMain ? main.cascadeEntries : [];
  const movedEntries = writeMain ? main.movedEntries : [];
  const { update } = getLinkUpdater(draft, main.plannedEntry);
  /**
   * Update the links in another file or entry saved along with the entry.
   * @param {Entry} entry Entry.
   * @param {EntryDraft} [fileDraft] Draft of the entry, if it’s a companion file.
   * @returns {Entry} Updated entry.
   */
  const updateLinks = (entry, fileDraft) => update(entry, fileDraft ? [fileDraft] : undefined);

  const companion = await buildCompanionChanges({
    draft,
    fileDrafts,
    slugs,
    prepared,
    otherReplacements: [
      ...referencedEntries.flatMap(getImageReplacements),
      ...getImageReplacements({ changes, savingAssets }),
    ],
    updateLinks,
  });

  addChanges(changes, companion.changes);
  savingAssets.push(...companion.savingAssets);

  if (writeMain) {
    const moved = await buildAssetChanges({
      draft,
      recreate,
      savingEntry: main.plannedEntry,
      changes,
      plan: prepared?.assetMovePlan,
    });

    changes.push(...moved.changes);
    savingAssets.push(...moved.savingAssets);
  }

  const pendingEntries = await preparePendingEntries({
    referencedEntries,
    replacements: getImageReplacements({ changes, savingAssets }),
    directPublish,
    updateLinks,
  });

  changes.push(...pendingEntries.flatMap((pendingEntry) => pendingEntry.changes));
  savingAssets.push(...pendingEntries.flatMap((pendingEntry) => pendingEntry.savingAssets));
  // The metadata edits made to the assets the entry uses go along with it, after the changes that
  // may move the assets
  addChanges(changes, getDraftAssetMetadataChanges({ draft, changes, savingEntry }));

  const otherSavingEntries = [
    ...cascadeEntries,
    ...movedEntries,
    ...pendingEntries.map((pendingEntry) => pendingEntry.entry),
  ];

  const { changes: imageChanges, savingEntries: imageEntries } = await collectReplacedImageChanges({
    useWorkflow,
    changes,
    savingAssets,
    savingEntries: [
      ...(writeMain ? [savingEntry] : []),
      ...companion.savingEntries,
      ...otherSavingEntries,
    ],
  });

  changes.push(...imageChanges);
  otherSavingEntries.push(...imageEntries);

  // The ordinary save of a collection without a workflow is left alone, as it has no pull request
  // to fall back on
  if (directPublish) {
    checkDirectPublish({ draft, changes, savingEntry });
  }

  return {
    savingEntry,
    writeMain,
    changes,
    savingAssets,
    companionEntries: companion.savingEntries.map((entry, index) => ({
      collectionName: fileDrafts[index].collectionName,
      entry,
    })),
    deletedEntryIds: companion.savingEntries.flatMap(({ id, locales }) =>
      Object.keys(locales).length ? [] : [id],
    ),
    pendingEntries,
    otherSavingEntries,
    rewrittenEntries: [...cascadeEntries, ...movedEntries],
    revertedIds: writeMain ? main.revertedIds : undefined,
  };
};

/**
 * Save the entry draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft to save.
 * @param {boolean} [args.skipCI] Whether to disable automatic deployments for the change.
 * @param {boolean} [args.overwrite] Whether to save even if someone else has changed the entry
 * since the draft was opened. Without it, such a save is refused with a `save_conflict` error whose
 * `cause` is the conflict found by {@link detectEntryConflict} or, with Editorial Workflow,
 * {@link detectWorkflowConflict}, so the user can be asked first.
 * An entry stored in a file with the other entries of the collection is still refused if its item
 * has changed, as it’s told by its position, and the item at the position may now be another entry
 * that has moved there.
 * @param {boolean} [args.publish] Whether to publish the entry along with the save, bypassing the
 * review: see the `direct_publish` publish mode option. A workflow draft without a pull request is
 * then committed straight to the configured branch. One with a pull request is still saved to it,
 * as the pull request may hold earlier changes too, and it’s up to the caller to merge it. The
 * `prePublish` and `postPublish` event hooks are only called here in the former case, as merging a
 * pull request calls them itself.
 * @returns {Promise<Entry>} Saved entry.
 * @throws {Error} When the entry is read-only, could not be validated or saved, would overwrite
 * someone else’s change, or is to be published along with changes that have to be reviewed
 * externally.
 */
export const saveEntry = async ({
  draft,
  skipCI = undefined,
  overwrite = false,
  publish = false,
}) => {
  // A collection can opt in or out of Editorial Workflow on its own, but an entry that already has
  // a pull request stays in it
  const useWorkflow = publish ? !!getUnpublishedEntryByDraft(draft) : isWorkflowDraft(draft);
  // Publishing without a pull request commits everything straight to the branch, so this commit is
  // what publishes the entry
  const directPublish = publish && !useWorkflow;
  const conflict = await checkSavable({ draft, useWorkflow, overwrite, publish });
  // Saving over a deletion writes the entry anew, as its files and the assets stored with it are
  // gone
  const recreate = conflict?.type === 'deleted';
  const plan = await planSave({ draft, useWorkflow, recreate, directPublish });
  const { savingEntry, writeMain, pendingEntries, otherSavingEntries, deletedEntryIds } = plan;

  const results = await commitChanges({
    ...plan,
    draft,
    useWorkflow,
    options: {
      commitType: draft.isNew || recreate ? 'create' : 'update',
      collection: draft.collection,
      entry: savingEntry,
      fileName: draft.fileName,
      skipCI,
    },
  });

  // The store only replaces the entries saved, so one with every file deleted has to be removed
  if (!useWorkflow && deletedEntryIds.length) {
    allEntries.current = allEntries.current.filter(({ id }) => !deletedEntryIds.includes(id));
  }

  await finishSave({
    draft,
    savingEntry,
    pendingEntries,
    useWorkflow,
    skipCI,
    count: countEntries([savingEntry, ...otherSavingEntries]),
    directPublish,
  });

  // A pull request stands for the whole entry, whichever of its files have been written
  if (writeMain || useWorkflow) {
    return results.savedEntries[0];
  }

  // The main file hasn’t been written, so the entry is still the one in the store
  return /** @type {Entry} */ (allEntries.current.find(({ id }) => id === savingEntry.id));
};
