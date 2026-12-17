import { _ } from '@sveltia/i18n';

import { getConnectionErrorKey } from '$lib/services/app/connectivity';
import { isLockedFork } from '$lib/services/workflow/forks';

/**
 * @import { ForkHead, InternalCollection, InternalCollectionFile } from '$lib/types/private';
 * @import { EntryConflict } from '$lib/services/contents/draft/save/conflict';
 */

/**
 * Check whether the entry being edited can be duplicated from the editor options menu.
 * @param {object} args Arguments.
 * @param {InternalCollection} [args.collection] Collection the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file, if the entry is one. A
 * collection file is part of the collection definition, so it can’t be duplicated.
 * @param {boolean} args.isIndexFile Whether the entry is the index file of a collection with nested
 * entries.
 * @param {boolean} args.readonly Whether the entry is read-only.
 * @param {boolean} args.creationDisabled Whether creating new entries is currently disabled.
 * @returns {boolean} Result.
 */
export const canDuplicateEntry = ({
  collection,
  collectionFile,
  isIndexFile,
  readonly,
  creationDisabled,
}) =>
  !readonly &&
  !collectionFile &&
  !isIndexFile &&
  !(collection?._type === 'entry' && collection.duplicate === false) &&
  !creationDisabled;

/**
 * Get which of the menu items that take the entry being edited off the site are offered.
 * @param {object} args Arguments.
 * @param {boolean} args.publishedVersionExists Whether the entry has a published version, which
 * means it’s also under review when it has a pull request.
 * @param {boolean} args.canDeleteEntry Whether the user can delete the entry.
 * @param {boolean} args.isCollectionFile Whether the entry is a collection file, which is part of
 * the collection definition, so it can only be discarded.
 * @param {boolean} args.readonly Whether the entry is read-only.
 * @param {boolean} args.locked Whether the entry’s content can’t be changed: it’s read-only, or
 * awaiting deletion.
 * @returns {{ discard: boolean, delete: boolean }} Whether to offer the item that discards the pull
 * request, or deletes an entry that has never been published, and the one that deletes a published
 * entry under review.
 */
export const getRemovalMenuItems = ({
  publishedVersionExists,
  canDeleteEntry,
  isCollectionFile,
  readonly,
  locked,
}) => ({
  discard: !readonly && (publishedVersionExists || (canDeleteEntry && !isCollectionFile)),
  delete: publishedVersionExists && canDeleteEntry && !isCollectionFile && !locked,
});

/**
 * How a failed save is reported to the user.
 * @typedef {{ type: 'conflict', conflict: EntryConflict } | { type: 'validation' } |
 * { type: 'error', message: string, unexpected: boolean }} SaveFailure
 */

/**
 * Work out how to report the given error thrown while saving an entry: invalid fields are pointed
 * out, someone else’s change to the entry is left for the user to decide on, a lost connection
 * comes with the assurance that the changes are still in the editor, and anything else is shown as
 * an error, with the backend’s message if there is one. A server error without a message,
 * e.g. a gateway’s HTML error page, leaves only the generic description, rather than the
 * `saving_failed` key.
 * @param {any} ex Error.
 * @returns {SaveFailure} Report. `unexpected` is `true` for an error that doesn’t come from the
 * save itself, which is worth logging.
 */
export const getSaveFailure = (ex) => {
  if (ex.message === 'validation_failed') {
    return { type: 'validation' };
  }

  if (ex.message === 'save_conflict') {
    return { type: 'conflict', conflict: ex.cause };
  }

  const connectionErrorKey = getConnectionErrorKey(ex);

  // The server couldn’t be reached, whichever step of the save needed it
  if (connectionErrorKey) {
    return { type: 'error', message: _(`saving_entry.${connectionErrorKey}`), unexpected: false };
  }

  if (ex.message === 'saving_failed') {
    return { type: 'error', message: ex.cause?.message ?? '', unexpected: false };
  }

  return { type: 'error', message: '', unexpected: true };
};

/**
 * Get what the entry editor toolbar offers for the entry being edited.
 * @param {object} args Arguments.
 * @param {InternalCollection} [args.collection] Collection the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file, if the entry is one.
 * @param {boolean} args.isIndexFile Whether the entry is the index file of a collection with nested
 * entries.
 * @param {boolean} args.hasPullRequest Whether the entry has a pull request.
 * @param {boolean} args.workflowEnabled Whether the collection uses Editorial Workflow.
 * @param {boolean} args.publishedVersionExists Whether the entry has a published version.
 * @param {boolean} args.discardsDraft Whether deleting the entry just throws the draft away, as it
 * was never published. See `isDiscardableDraft()`.
 * @param {boolean} args.pendingDeletion Whether the entry is awaiting deletion.
 * @param {boolean} args.readonly Whether the entry is read-only.
 * @param {boolean} args.openAuthoring Whether the user is an Open Authoring contributor.
 * @param {ForkHead} [args.fork] Fork the entry’s pull request comes from, if a contributor opened
 * it from their fork.
 * @param {boolean} args.creationDisabled Whether creating new entries is currently disabled.
 * @returns {{ useWorkflow: boolean, discardsDraft: boolean, locked: boolean,
 * canDuplicate: boolean, removalMenuItems: { discard: boolean, delete: boolean },
 * showPublishControl: boolean }} Whether the entry is saved to a pull request, whether deleting it
 * just throws the draft away, whether its content can’t be changed, whether it can be duplicated,
 * which removal menu items are offered, and whether the control to publish the entry, or to review
 * its pull request on the Git service, has a place in the toolbar.
 */
export const getEntryToolbarState = ({
  collection,
  collectionFile,
  isIndexFile,
  hasPullRequest,
  workflowEnabled,
  publishedVersionExists,
  discardsDraft,
  pendingDeletion,
  readonly,
  openAuthoring,
  fork = undefined,
  creationDisabled,
}) => {
  // A collection can opt in or out of Editorial Workflow with its own `publish_mode` option, but an
  // entry that already has a pull request stays in it until it’s published or discarded
  const useWorkflow = hasPullRequest || workflowEnabled;
  // The `delete` option only blocks taking an entry off the site. Discarding a pull request leaves
  // the published version untouched, so it stays available even when deletion is disabled
  const canDelete = !(collection?._type === 'entry' && collection.delete === false);
  // Taking a published entry off the site is a maintainer’s call. An Open Authoring contributor can
  // discard their own draft, but not propose the removal of something already live. Nor does a
  // maintainer propose it in a contributor’s pull request, which they can only close
  const canDeleteEntry = canDelete && (discardsDraft || (!openAuthoring && !fork));
  // An entry awaiting deletion is read-only: there’s nothing to save or move through the stages,
  // only the deletion itself to carry out or call off. An entry in a read-only collection, or a
  // read-only collection file, can only be viewed: there’s nothing to save, move through the
  // stages, publish, discard or delete. Neither kind of entry can have its content changed
  const locked = pendingDeletion || readonly;

  return {
    useWorkflow,
    discardsDraft,
    locked,
    canDuplicate: canDuplicateEntry({
      collection,
      collectionFile,
      isIndexFile,
      readonly,
      creationDisabled,
    }),
    // A collection file is part of the collection definition, so it can only be discarded
    removalMenuItems: getRemovalMenuItems({
      publishedVersionExists,
      canDeleteEntry,
      isCollectionFile: !!collectionFile,
      readonly,
      locked,
    }),
    // A read-only entry has nothing to publish, except one from a contributor’s pull request that
    // maintainers can’t push to: it still gets the link to review the pull request on the Git
    // service, the only place it can be dealt with
    showPublishControl: hasPullRequest && (!readonly || isLockedFork(fork)),
  };
};
