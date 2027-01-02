import { unique } from '@sveltia/utils/array';

import { backend } from '$lib/services/backends';
import { lockedBranch, mergeLockedBranch } from '$lib/services/backends/branch-access';
import { changeSet } from '$lib/services/backends/branch-selection';
import { getDeletionGroup } from '$lib/services/backends/git/shared/pull-requests';
import { cmsConfig } from '$lib/services/config';
import { isDraftReadonly } from '$lib/services/config/readonly';
import { allEntries, findEntryByPaths } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { getHostDraft } from '$lib/services/contents/draft/host-draft';
import { getEntryPaths, getOwnPreviousPaths } from '$lib/services/contents/entry/paths';
import {
  createDerivedState,
  createRawState,
  createRootEffect,
} from '$lib/services/utils/state.svelte';
import { isEntryBranch } from '$lib/services/workflow/branch';
import {
  getPublishMode,
  isWorkflowConfigured,
  isWorkflowMode,
} from '$lib/services/workflow/config';
import { getEntryPullRequest } from '$lib/services/workflow/entry-pull-request';
import { isReviewedExternally } from '$lib/services/workflow/external-review';
import { isForkEntry } from '$lib/services/workflow/forks';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { isUnpublishedEntry } from '$lib/services/workflow/predicates';
import {
  getCollectionPublishModeOptions,
  getEntryStage,
  getWorkflowStages,
  isLastStage,
} from '$lib/services/workflow/stages';

/**
 * @import {
 * CompanionEntry,
 * Entry,
 * EntryDraft,
 * InternalCollection,
 * UnpublishedEntry,
 * UnpublishedEntryProps,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 * @import { Collection } from '$lib/types/public';
 */

/**
 * Whether Editorial Workflow is enabled for any content. It requires both the `editorial_workflow`
 * publish mode — for the whole site or for at least one collection — and a backend service that
 * implements the feature. This decides whether the feature is set up at all: the pull requests are
 * listed and the Editorial Workflow page is offered. Whether a particular entry goes through the
 * workflow is up to {@link isWorkflowEnabled}, because a collection can opt in or out on its own.
 */
export const workflowEnabled = createDerivedState(
  () => isWorkflowConfigured(cmsConfig.current) && !!backend.current?.workflow,
);

/**
 * Check whether the entries in the given collection go through Editorial Workflow. The
 * collection-level `publish_mode` option overrides the site-level one. A contributor working on a
 * fork with Open Authoring can’t write to the configured repository, so their changes always go
 * through a pull request, whatever the collection says.
 * @param {Collection | undefined} collection Collection. `undefined` falls back to the site-level
 * publish mode.
 * @returns {boolean} `true` if a change to an entry in the collection is saved to a pull request
 * rather than committed to the configured branch.
 * @see https://github.com/decaporg/decap-cms/issues/1571
 */
export const isWorkflowEnabled = (collection) =>
  !!backend.current?.workflow &&
  // A change set is reviewed as a whole, so its changes are committed to its branch directly
  !changeSet.current &&
  (openAuthoring.current ||
    isWorkflowMode(getPublishMode({ cmsConfig: cmsConfig.current, collection })));

/**
 * List of all the unpublished entries retrieved from the backend’s open pull requests, including
 * those from the pull requests contributors have opened from their forks. Only the Editorial
 * Workflow board and the code that loads, stores and acts on a pull request read this list; the
 * rest of the CMS reads {@link unpublishedEntries}.
 * @type {{ current: UnpublishedEntry[] }}
 */
export const allUnpublishedEntries = createRawState([]);

/**
 * List of the unpublished entries the CMS shows in place of the published ones, in the entry list,
 * the search results and the editor: all of {@link allUnpublishedEntries} but those from the pull
 * requests contributors have opened from their forks, which are only reached from the Editorial
 * Workflow board. Leaving them out here rather than where they’re read means new code doesn’t take
 * untrusted entries in without meaning to. See {@link isForkEntry}.
 * @type {{ readonly current: UnpublishedEntry[] }}
 */
export const unpublishedEntries = createDerivedState(() =>
  // Keep the same array when there’s nothing to leave out, to avoid needless recomputation
  allUnpublishedEntries.current.some(isForkEntry)
    ? allUnpublishedEntries.current.filter((entry) => !isForkEntry(entry))
    : allUnpublishedEntries.current,
);

/**
 * Whether the unpublished entry list is being loaded or updated.
 */
export const unpublishedEntriesLoading = createRawState(false);

/**
 * Whether the unpublished entries have been loaded at least once, successfully or not.
 */
export const unpublishedEntriesLoaded = createRawState(false);

/**
 * Mark the unpublished entries as loaded, even when loading them has failed, so an entry opened
 * with a deep link isn’t stuck on the loading state forever.
 */
export const finishLoadingUnpublishedEntries = () => {
  unpublishedEntriesLoading.current = false;
  unpublishedEntriesLoaded.current = true;
};

/**
 * Workflow branches of the entries being published, which is to say whose pull request is being
 * merged. A merge can take minutes when the Git service waits for a pipeline, and the view that
 * started it is created afresh each time it opens, so the wait is recorded here rather than in that
 * view: any view can then show the entry as busy.
 * @type {{ current: string[] }}
 */
export const publishingBranches = createRawState([]);

/**
 * Whether everything needed to resolve an entry is available. The unpublished entries are fetched
 * after the initial data load, so an entry opened with a deep link can’t be resolved until they
 * arrive: a draft for a new entry wouldn’t be found at all, and a draft updating a published entry
 * would fall back to the published version.
 */
export const workflowDataReady = createDerivedState(
  () => !workflowEnabled.current || unpublishedEntriesLoaded.current,
);

/**
 * Wait until the unpublished entries are there, for a change that depends on them. It’s only a few
 * seconds after the initial data load.
 * @returns {Promise<void>}
 */
const waitForWorkflowData = async () => {
  if (workflowDataReady.current) {
    return;
  }

  /** @type {PromiseWithResolvers<void>} */
  const { promise, resolve } = Promise.withResolvers();

  const stop = createRootEffect(() => {
    if (workflowDataReady.current) {
      resolve();
    }
  });

  await promise;
  stop();
};

/**
 * Get the unpublished entries in the given collection.
 * @param {string | undefined} collectionName Collection name.
 * @returns {UnpublishedEntry[]} Unpublished entries.
 */
export const getUnpublishedEntriesByCollection = (collectionName) =>
  collectionName
    ? unpublishedEntries.current.filter(
        ({ workflow }) => workflow.collectionName === collectionName,
      )
    : [];

/**
 * Get the entries in the given collection that ride along in the pull requests of the given
 * unpublished entries, either the new ones or the existing ones changed there.
 * @param {string} collectionName Collection name.
 * @param {UnpublishedEntry[]} entries Unpublished entries to look in.
 * @param {boolean} edited Whether to get the existing entries rather than the new ones.
 * @returns {Entry[]} Entries.
 */
const filterCompanionEntries = (collectionName, entries, edited) =>
  entries.flatMap(({ workflow }) =>
    (workflow.companions ?? []).flatMap((companion) =>
      companion.collectionName === collectionName && !!companion.edited === edited
        ? [companion.entry]
        : [],
    ),
  );

/**
 * Get the new entries in the given collection that ride along in the pull request of an entry of
 * another collection. See {@link UnpublishedEntryProps.companions}. The existing entries changed in
 * such a pull request are left out: see {@link getEditedCompanionEntries}.
 * @param {string} collectionName Collection name.
 * @param {UnpublishedEntry[]} [entries] Unpublished entries to look in. Defaults to all of them.
 * @returns {Entry[]} Entries.
 */
export const getCompanionEntries = (collectionName, entries = unpublishedEntries.current) =>
  filterCompanionEntries(collectionName, entries, false);

/**
 * Get the existing entries in the given collection that have been changed in the pull request of an
 * entry of another collection, as they stand on its branch. See
 * {@link UnpublishedEntryProps.companions}.
 * @param {string} collectionName Collection name.
 * @param {UnpublishedEntry[]} [entries] Unpublished entries to look in. Defaults to all of them.
 * @returns {Entry[]} Entries.
 */
export const getEditedCompanionEntries = (collectionName, entries = unpublishedEntries.current) =>
  filterCompanionEntries(collectionName, entries, true);

/**
 * Get the paths of the existing entries a pull request changes along with its entry: those they
 * have on its branch, and those their published versions have on the configured branch, where the
 * pull request can only change or remove a file. A published version is found by ID, which an
 * edited companion keeps, so one the pull request has renamed is found as well.
 * @param {CompanionEntry[]} companions Entries riding along in the pull request.
 * @returns {{ paths: string[], publishedPaths: Set<string> }} Paths on the branch, and those on the
 * configured branch.
 */
export const getEditedCompanionPaths = (companions) => {
  const editedEntries = companions.flatMap(({ entry, edited }) => (edited ? [entry] : []));

  return {
    paths: unique(editedEntries.flatMap((entry) => getEntryPaths(entry))),
    publishedPaths: new Set(
      editedEntries.flatMap(({ id }) => {
        const publishedEntry = allEntries.current.find((entry) => entry.id === id);

        return publishedEntry ? getEntryPaths(publishedEntry) : [];
      }),
    ),
  };
};

/**
 * Find the unpublished entry whose pull request changes the given existing entry along with it,
 * the entry having been edited from a Relation field.
 * @param {Entry} entry Published entry.
 * @returns {UnpublishedEntry | undefined} Unpublished entry.
 */
export const findEditingUnpublishedEntry = (entry) =>
  unpublishedEntries.current.find(({ workflow }) =>
    (workflow.companions ?? []).some(
      (companion) => companion.edited && companion.entry.id === entry.id,
    ),
  );

/**
 * Get the entries in the given collection that pull requests hold: its unpublished entries, and the
 * new entries riding along in the pull request of an entry of another collection. They take up a
 * slug, a file path or a number as much as the published entries do.
 * @param {string} collectionName Collection name.
 * @returns {Entry[]} Entries.
 */
export const getPullRequestEntries = (collectionName) => [
  ...getUnpublishedEntriesByCollection(collectionName),
  ...getCompanionEntries(collectionName),
];

/**
 * Check whether the given unpublished entry is the one an editor route addresses.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.subPath Entry sub path, or collection file name.
 * @returns {boolean} Result.
 */
const isAddressedEntry = (entry, { collectionName, subPath }) =>
  entry.workflow.collectionName === collectionName &&
  // A collection file is addressed by its name, while its `subPath` is the whole file path
  (entry.workflow.fileName !== undefined
    ? entry.workflow.fileName === subPath
    : entry.subPath === subPath);

/**
 * Find the unpublished entry that matches the given collection name and entry sub path. This is
 * used to open the entry editor with the pull request’s version of the entry rather than the
 * published version.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.subPath Entry sub path, or collection file name.
 * @returns {UnpublishedEntry | undefined} Unpublished entry.
 */
export const getUnpublishedEntry = ({ collectionName, subPath }) =>
  unpublishedEntries.current.find((entry) => isAddressedEntry(entry, { collectionName, subPath }));

/**
 * Get the depth of the given entry in its collection.
 * @param {Entry} entry Entry.
 * @returns {number} Number of path segments in its sub path.
 */
const getSubPathDepth = ({ subPath }) => subPath.split('/').length;

/**
 * Find the unpublished entry whose pull request has renamed or moved the given published entry, so
 * that the editor route of the published entry opens the pending version rather than starting a
 * second pull request. Only a previous path the unpublished entry no longer occupies counts:
 * `previousPaths` is also recorded by a save that renames nothing, and all the entries of an array
 * file collection share one path, so opening one item would otherwise open another’s draft. The
 * paths can include those of the entries moved along with a nested one, if the Git service reports
 * their files as deleted and added rather than renamed, so the draft is taken to be that of the
 * topmost entry. Nor can a pull request that edits one entry while deleting another pass the
 * deletion off as a rename: a draft still at a path of a published entry is that entry’s. Entries
 * from contributors’ forks are left out. See {@link unpublishedEntries}.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {Entry} args.entry Published entry.
 * @returns {UnpublishedEntry | undefined} Unpublished entry.
 */
export const getRenamedUnpublishedEntry = ({ collectionName, entry }) => {
  const paths = new Set(getEntryPaths(entry));
  const depth = getSubPathDepth(entry);

  // The last one wins if there are several, as in {@link swapUnpublishedEntries}
  return getUnpublishedEntriesByCollection(collectionName).findLast((unpublishedEntry) => {
    const currentPaths = new Set(getEntryPaths(unpublishedEntry));
    const currentEntry = findEntryByPaths(currentPaths);

    // Some of the locales can stay where they are, in which case it’s the given entry
    if (currentEntry && currentEntry !== entry) {
      return false;
    }

    const vacatedPaths = getOwnPreviousPaths(unpublishedEntry).filter(
      (path) => !currentPaths.has(path),
    );

    return (
      vacatedPaths.some((path) => paths.has(path)) &&
      !vacatedPaths.some((path) => {
        const publishedEntry = findEntryByPaths([path]);

        return !!publishedEntry && getSubPathDepth(publishedEntry) < depth;
      })
    );
  });
};

/**
 * Find the unpublished entry that matches the given collection name and entry sub path in the pull
 * request with the given number, which a contributor has opened from their fork. Such an entry is
 * only opened from the Editorial Workflow board, which names the pull request in the editor’s URL,
 * as several pull requests can hold the same entry. See {@link unpublishedEntries}.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.subPath Entry sub path, or collection file name.
 * @param {number} args.number Pull request number.
 * @returns {UnpublishedEntry | undefined} Unpublished entry.
 */
export const getForkUnpublishedEntry = ({ collectionName, subPath, number }) =>
  allUnpublishedEntries.current.find(
    (entry) =>
      isForkEntry(entry) &&
      entry.workflow.pullRequest.number === number &&
      isAddressedEntry(entry, { collectionName, subPath }),
  );

/**
 * Find the unpublished entry whose workflow branch addresses the given entry. This is the entry the
 * branch was opened for, which stays the same after the slug has been edited, unlike the result of
 * {@link getUnpublishedEntry}. A branch name says nothing about what the pull request holds, so the
 * unpublished entry also has to be the given one: one of its files, or of the files it vacates, is
 * one of the entry’s. Without that, anyone who can push could open a pull request under an entry’s
 * branch name that holds another entry, and the editor of the first would offer to publish it.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.slug Entry slug, or collection file name.
 * @param {Entry | undefined} args.entry Entry the branch would hold, as it stands before the
 * changes. `undefined` for a new entry, which has no pull request yet.
 * @returns {UnpublishedEntry | undefined} Unpublished entry.
 */
export const getUnpublishedEntryBySlug = ({ collectionName, slug, entry }) => {
  if (!entry) {
    return undefined;
  }

  const paths = new Set(getEntryPaths(entry));

  return unpublishedEntries.current.find(
    (unpublishedEntry) =>
      isEntryBranch({
        branch: unpublishedEntry.workflow.pullRequest.branch,
        collectionName,
        slug,
      }) &&
      getEntryPaths(unpublishedEntry, { includePrevious: true }).some((path) => paths.has(path)),
  );
};

/**
 * Find the unpublished entry with the given ID in the store. The pull requests are read again from
 * time to time, which can replace an entry while a card is being dragged or a confirmation dialog
 * is open, or take it off the board altogether if its pull request has been merged or closed in the
 * meantime; acting on a copy held since then would put stale content back.
 * @param {string | undefined} id Entry ID, e.g. of the entry as it was when an action started.
 * @returns {UnpublishedEntry | undefined} Current entry, or `undefined` if there’s none.
 */
export const getUnpublishedEntryById = (id) =>
  id ? allUnpublishedEntries.current.find((entry) => entry.id === id) : undefined;

/**
 * Find the unpublished entry that corresponds to the given workflow branch.
 * @param {string} branch Branch name.
 * @returns {UnpublishedEntry | undefined} Unpublished entry.
 */
export const getUnpublishedEntryByBranch = (branch) =>
  allUnpublishedEntries.current.find(({ workflow }) => workflow.pullRequest.branch === branch);

/**
 * Find the unpublished entry that the given draft is editing. The draft holds the entry as it was
 * when the editor opened it, and the entry can change while the editor stays open — its status from
 * the status menu or the Editorial Workflow page, its head commit with each save — so the entry is
 * read from the store rather than from that snapshot. The branch the entry is already associated
 * with is preferred over the one derived from the slug: the branch keeps the slug the pull request
 * was opened with, so an entry whose slug has been edited since no longer matches it by slug.
 * @param {EntryDraft | { collectionName: string, fileName?: string, originalEntry?: Entry }} draft
 * Draft, or the collection, collection file and original entry of one. There’s no original entry
 * for a new entry, which has no pull request yet.
 * @returns {UnpublishedEntry | undefined} Unpublished entry.
 */
export const getUnpublishedEntryByDraft = (draft) => {
  // The draft of a companion file is that of an entry of its own, while the pull request is the
  // main entry’s
  const { collectionName, fileName, originalEntry } = getHostDraft(
    /** @type {EntryDraft} */ (draft),
  );

  if (!originalEntry) {
    return undefined;
  }

  const branch = getEntryPullRequest(originalEntry)?.branch;

  return (
    (branch ? getUnpublishedEntryByBranch(branch) : undefined) ??
    getUnpublishedEntryBySlug({
      collectionName,
      slug: fileName ?? originalEntry.slug,
      entry: originalEntry,
    })
  );
};

/**
 * Check whether the given draft edits an entry from a contributor’s pull request that is no longer
 * open, e.g. merged or closed on the Git service since the editor was opened. There’s nothing left
 * to save it to: the changes must not go to the configured branch, or to a pull request of the
 * maintainers’ own, without anyone meaning to put them there, which is where a save would otherwise
 * take them now that the entry is no longer in the store.
 * @param {Pick<EntryDraft, 'collectionName' | 'fileName' | 'originalEntry'> | null} [draft] Draft,
 * if any.
 * @returns {boolean} Result.
 */
export const isOrphanedForkDraft = (draft) =>
  !!draft && isForkEntry(draft.originalEntry) && !getUnpublishedEntryByDraft(draft);

/**
 * Check whether the changes made in the given draft go to a pull request rather than the configured
 * branch. That’s the case when the draft’s collection uses Editorial Workflow, but also when the
 * entry already has a pull request: a contributor working on a fork always opens one, whatever the
 * collection’s publish mode, and a maintainer editing that entry has to keep working in it — saving
 * the pull request’s unreviewed content straight to the configured branch would bypass the review
 * and leave the pull request open.
 * @param {EntryDraft | { collection?: Collection, collectionName: string, fileName?: string,
 * originalEntry?: Entry }} draft Draft, or the collection, collection file and original entry of
 * one. A draft has to be passed as is, as that of a companion file is only linked to the main draft
 * by its identity.
 * @returns {boolean} `true` if the draft is saved through Editorial Workflow.
 */
export const isWorkflowDraft = (draft) =>
  isWorkflowEnabled(draft.collection) || !!getUnpublishedEntryByDraft(draft);

/**
 * Check whether the given draft of an existing entry was made from the version on the configured
 * branch, and no pull request has been opened for the entry since. That’s the version a save is
 * then compared with, whether it goes to the branch or starts a new pull request. Otherwise, it’s
 * compared with the pull request.
 * @param {EntryDraft} draft Draft.
 * @returns {boolean} Result.
 */
export const isPublishedEntryDraft = (draft) =>
  !getEntryPullRequest(draft.originalEntry) && !getUnpublishedEntryByDraft(draft);

/**
 * Check whether the given entry is awaiting removal from the site. Such an entry can’t be edited:
 * the only things left to do with it are carrying the deletion out or calling it off.
 * @param {Entry | undefined} entry Entry to check, published or not.
 * @returns {boolean} `true` if a pull request is pending that deletes the entry.
 */
export const isPendingDeletion = (entry) =>
  /** @type {UnpublishedEntry | undefined} */ (entry)?.workflow?.status === 'pending_deletion';

/**
 * Check whether an entry draft is shown for reference only, which is when it’s read-only (see
 * {@link isDraftReadonly}) or awaiting deletion (see {@link isPendingDeletion}). Its content can’t
 * be changed then, nor can its locales be enabled.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @returns {boolean} Result.
 */
export const isDraftLocked = (draft) =>
  isDraftReadonly(draft) || isPendingDeletion(draft?.originalEntry);

/**
 * Get the entries deleted along with the given unpublished entry. A selection of entries is deleted
 * with the same reference rewrite in each pull request, so the other entries awaiting deletion in
 * the pull requests recording the same selection count as part of it. A selection is recorded per
 * collection, or collection file, so they all belong to the same one as the entry. An entry deleted
 * on its own, or by a pull request opened before the selection was recorded, rewrites only the
 * references to itself. The entry is matched by ID, as the store may have replaced it with a copy
 * since it was read.
 * @param {UnpublishedEntry} entry Unpublished entry awaiting deletion.
 * @returns {UnpublishedEntry[]} The entry, followed by the others deleted with it.
 */
export const getDeletionSelection = (entry) => {
  const deletionGroup = getDeletionGroup(entry.workflow.pullRequest);

  if (!deletionGroup) {
    return [entry];
  }

  return [
    entry,
    ...unpublishedEntries.current.filter(
      (e) =>
        e.id !== entry.id &&
        isPendingDeletion(e) &&
        getDeletionGroup(e.workflow.pullRequest) === deletionGroup,
    ),
  ];
};

/**
 * Check whether the signed-in user can merge the given pull request, which is what publishing an
 * unpublished entry does. A protected branch may let a user push to the workflow branches, but not
 * merge into the configured branch. When the backend doesn’t tell, the merge is left to it to allow
 * or refuse. A pull request a contributor opened from their fork is never merged here: the CMS only
 * shows the entry, while anything else on the contributor’s branch would be merged along with it,
 * so it’s reviewed and merged on the Git service instead.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {boolean} Result.
 */
export const canMergePullRequest = (pullRequest) =>
  !pullRequest.fork && pullRequest.canMerge !== false && !mergeLockedBranch.current;

/**
 * Check whether the publish controls are offered at all: an Open Authoring contributor can’t
 * publish anything, and the collection’s `publish` option can hide them.
 * @param {InternalCollection | undefined} collection Collection the entry belongs to.
 * @returns {boolean} Result.
 */
const isPublishVisible = (collection) => !openAuthoring.current && collection?.publish !== false;

/**
 * Check whether the review can be skipped for the entries saved or published along with an entry:
 * those created or edited from its Relation fields. An entry of another collection under Editorial
 * Workflow is reviewed along with the entry it rides along with, so it can only skip the review if
 * its own collection lets it with the `direct_publish` option as well. This is the publishing side
 * of the rule `canSaveAlongHost()` in the Relation field’s quick-add service applies to saving.
 * @param {{ collectionName: string }[]} entries Entries saved or published along with the entry.
 * @returns {boolean} Result.
 */
export const canSkipReviewAlong = (entries) =>
  entries.every(({ collectionName }) => {
    const collection = getCollection(collectionName);

    return (
      !isWorkflowEnabled(collection) || getCollectionPublishModeOptions(collection).directPublish
    );
  });

/**
 * Check whether the given unpublished entry is at a stage it can be published from, and the
 * publish controls are offered at all. See {@link isPublishAllowed}.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {InternalCollection | undefined} collection Collection the entry belongs to.
 * @returns {boolean} Result.
 */
const isPublishStage = (entry, collection) =>
  isPublishVisible(collection) &&
  (isPendingDeletion(entry) ||
    isLastStage(entry, collection) ||
    // Direct publishing bypasses the review, so an entry can be published from any stage, as long
    // as the entries riding along with it can skip theirs
    (getCollectionPublishModeOptions(collection).directPublish &&
      canSkipReviewAlong(entry.workflow.companions ?? [])));

/**
 * Check whether the signed-in user gets the control to publish the given unpublished entry, or to
 * carry out its pending deletion. The entry can only be published from the last stage — the
 * drafting stage with Preview Workflow — unless the `direct_publish` publish mode option lets it
 * skip the review. The collection’s `publish` option can hide the control altogether, so an editor
 * can move an entry through the review stages but leave the actual publishing to someone else. An
 * Open Authoring contributor can’t merge a pull request on the configured repository, and neither
 * can a user who can push to the entry’s branch but not merge into the configured branch. Neither
 * is an entry reviewed externally: see {@link isReviewedExternally}.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {InternalCollection | undefined} collection Collection the entry belongs to.
 * @returns {boolean} Result.
 */
export const isPublishAllowed = (entry, collection) =>
  canMergePullRequest(entry.workflow.pullRequest) &&
  !isReviewedExternally(entry) &&
  isPublishStage(entry, collection);

/**
 * Check whether an entry reviewed externally is far enough along to be merged on the Git service:
 * it has left the drafting stage, or is awaiting deletion. An entry whose collection has the
 * drafting stage only, but is reviewed externally because of an entry riding along with it, has no
 * later stage to move to.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {InternalCollection | undefined} collection Collection the entry belongs to.
 * @returns {boolean} Result.
 */
const isExternalReviewStage = (entry, collection) =>
  getEntryStage(entry, collection) !== 'draft' || getWorkflowStages(collection).length === 1;

/**
 * Get the control the signed-in user gets in the place of the Publish button for the given
 * unpublished entry: the Publish button itself when they can publish the entry (see
 * {@link isPublishAllowed}), or otherwise a link to its pull request on the Git service in the
 * cases below.
 *
 * An Open Authoring contributor gets it for their own pull request. So does anyone for an entry
 * reviewed externally (see {@link isReviewedExternally}) that has left the drafting stage or is
 * awaiting deletion, even with the `publish: false` collection option, as the link publishes
 * nothing. And so does anyone for a pull request a contributor opened from their fork, at a stage
 * it could otherwise be published from: see {@link canMergePullRequest}.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @param {InternalCollection | undefined} collection Collection the entry belongs to.
 * @returns {'publish' | 'review' | undefined} Control, or `undefined` if there’s none.
 */
export const getPublishAction = (entry, collection) => {
  if (isPublishAllowed(entry, collection)) {
    return 'publish';
  }

  const { url, closed } = entry.workflow.pullRequest;

  if (!url || closed) {
    return undefined;
  }

  if (openAuthoring.current) {
    return 'review';
  }

  if (isReviewedExternally(entry)) {
    return isExternalReviewStage(entry, collection) ? 'review' : undefined;
  }

  return isForkEntry(entry) && isPublishStage(entry, collection) ? 'review' : undefined;
};

/**
 * Check whether the signed-in user gets the option to save the entry being edited and publish it in
 * one go, bypassing the review, as enabled with the `direct_publish` publish mode option. The
 * collection’s `publish` option hides it just like the Publish button, and an Open Authoring
 * contributor can’t publish anything. Without a pull request, the change is committed straight to
 * the configured branch, so the user has to be able to push there; with one, the pull request is
 * merged, so the user has to be able to merge it.
 * @param {InternalCollection | undefined} collection Collection the entry belongs to.
 * @param {UnpublishedEntry | undefined} entry Unpublished entry, if the entry has a pull request.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/980
 * @see https://github.com/decaporg/decap-cms/issues/4054
 */
export const isDirectPublishAllowed = (collection, entry) =>
  !!collection &&
  isPublishVisible(collection) &&
  getCollectionPublishModeOptions(collection).directPublish &&
  (entry
    ? canMergePullRequest(entry.workflow.pullRequest) && !isReviewedExternally(entry)
    : !lockedBranch.current);

/**
 * Replace each published entry that has an open pull request with its unpublished version, so a
 * list shows the pending content rather than what’s currently live. Entries are matched by file
 * path, including the paths a pull request renamed them from, so that editing a slug doesn’t make
 * the entry appear twice.
 * @param {Entry[]} entries Published entries.
 * @param {UnpublishedEntry[]} drafts Unpublished entries to swap in.
 * @returns {Entry[]} Entries with the drafts swapped in. The array is returned as is when there’s
 * nothing to swap, so a consumer can compare it by identity.
 */
export const swapUnpublishedEntries = (entries, drafts) => {
  if (!drafts.length) {
    return entries;
  }

  /** @type {Map<string, Entry>} */
  const draftMap = new Map();

  drafts.forEach((entry) => {
    getEntryPaths(entry, { includePrevious: true }).forEach((path) => draftMap.set(path, entry));
  });

  return entries.map(
    (entry) =>
      Object.values(entry.locales)
        .map(({ path }) => draftMap.get(path))
        .find(Boolean) ?? entry,
  );
};

/**
 * Get the full list of entries in a collection: the published ones, with any pending changes
 * swapped in, plus the unpublished entries that have never been published and are therefore missing
 * from {@link allEntries} altogether. Used where the two have to be counted or searched together,
 * unlike the entry list, which shows them as separate groups.
 * @param {Entry[]} entries Published entries.
 * @param {UnpublishedEntry[]} drafts Unpublished entries.
 * @returns {Entry[]} Merged entries. The given array is returned as is when there’s nothing to swap
 * or append.
 */
export const mergeUnpublishedEntries = (entries, drafts) => {
  const swapped = swapUnpublishedEntries(entries, drafts);
  const swappedIn = new Set(swapped);
  // Match by identity rather than by path, which a renamed entry would break
  const unpublished = drafts.filter((entry) => !swappedIn.has(entry));

  // Keep the array identity when there’s nothing to append, so consumers don’t recompute needlessly
  return unpublished.length ? [...swapped, ...unpublished] : swapped;
};

/**
 * Get the entry on the production branch that the given unpublished entry updates. Files are
 * matched by path, because an entry keeps its slug when updated.
 * @param {Entry} entry Entry, which is only looked up when it’s an unpublished one.
 * @returns {Entry | undefined} Published version, or `undefined` if the entry isn’t unpublished, or
 * is an entirely new one that has never been published.
 */
export const getPublishedVersion = (entry) => {
  const { workflow } = /** @type {UnpublishedEntry} */ (entry);

  if (!workflow) {
    return undefined;
  }

  // The pull request may have renamed the entry, in which case the published version is still at
  // one of the previous paths
  const paths = new Set(getEntryPaths(entry, { includePrevious: true }));

  // `allEntries` only holds published entries; an unpublished one lives in `unpublishedEntries`
  // until it’s merged
  return findEntryByPaths(paths);
};

/**
 * Get the published entry the given unpublished entry updates. Unlike `getPublishedVersion()`, an
 * entry that still sits at one of its paths is matched by those alone: the paths the pull request
 * vacates are only consulted for a renamed entry, so a pull request that edits one entry while
 * deleting another can’t pass the deletion off as the rename of the first. Moving a nested entry
 * vacates the paths of the entries below it as well, so of the entries found there, the one
 * highest up the tree is the one that moved.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Entry | undefined} Published entry, if any.
 */
export const getUpdatedEntry = (entry) => {
  const current = findEntryByPaths(getEntryPaths(entry));

  if (current) {
    return current;
  }

  return (entry.workflow.previousPaths ?? [])
    .map((path) => findEntryByPaths([path]))
    .filter((e) => !!e)
    .reduce(
      (highest, e) => (!highest || getSubPathDepth(e) < getSubPathDepth(highest) ? e : highest),
      /** @type {Entry | undefined} */ (undefined),
    );
};

/**
 * Get the IDs of the published entries with changes in an open pull request: those being edited in
 * one of their own, and those edited along with an entry referring to them. Changing such an entry
 * on the configured branch as well could leave the pull request with a conflict. The unpublished
 * entries are waited for if they’re still being loaded.
 * @returns {Promise<Set<string>>} IDs, which an entry keeps when the published entries are reloaded
 * in the meantime.
 */
export const getEntryIdsInPullRequests = async () => {
  await waitForWorkflowData();

  return new Set(
    unpublishedEntries.current.flatMap((unpublishedEntry) => {
      const publishedEntry = getPublishedVersion(unpublishedEntry);
      const { companions = [] } = unpublishedEntry.workflow;

      return [
        ...(publishedEntry ? [publishedEntry.id] : []),
        // An edited companion keeps the ID of its published version
        ...companions.flatMap(({ entry, edited }) => (edited ? [entry.id] : [])),
      ];
    }),
  );
};

/**
 * Check if the given unpublished entry updates an entry that already exists on the production
 * branch, rather than being an entirely new one. The result decides whether the pull request can be
 * discarded, leaving the published version behind, or the entry has to be deleted outright.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {boolean} `true` if a published version of the entry exists.
 */
export const hasPublishedVersion = (entry) => {
  // A collection file is part of the collection definition, so it stays on the site whether or not
  // it has been written yet. Discarding the pull request is the only way to undo the changes
  if (entry.workflow.fileName) {
    return true;
  }

  return !!getPublishedVersion(entry);
};

/**
 * Check if the given unpublished entry has a published version, like {@link hasPublishedVersion},
 * for use in a derived state. The entry can be published from another view, e.g. from the content
 * editor while the Editorial Workflow page is open, so {@link allEntries} is read here to make the
 * derived state depend on it. On its own, `hasPublishedVersion()` doesn’t always read the store: it
 * returns early for a collection file.
 * @param {UnpublishedEntry | undefined} entry Unpublished entry.
 * @returns {boolean} `true` if a published version of the entry exists, `false` if it doesn’t or
 * no entry is given.
 */
export const checkPublishedVersion = (entry) => {
  if (!entry) {
    return false;
  }

  // Create a dependency on the store
  void allEntries.current;

  return hasPublishedVersion(entry);
};

/**
 * Check if deleting the given entry only discards its draft: an entry with a pull request that has
 * never been published. Any other entry is taken off the site instead, through a pull request with
 * Editorial Workflow, as discarding its pull request would leave the published version on the
 * site. The entry list shows a pull request’s entry in place of the published one it changes, so
 * both the entry editor and the entry list tell the two apart this way. Like
 * {@link checkPublishedVersion}, it can be used in a derived state.
 * @param {Entry | UnpublishedEntry | undefined} entry Entry.
 * @returns {boolean} Result.
 */
export const isDiscardableDraft = (entry) =>
  isUnpublishedEntry(entry) && !checkPublishedVersion(entry);
