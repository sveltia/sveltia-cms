import { createUpdateToast } from '$lib/services/app/update-toast';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';
import { recreateDraft } from '$lib/services/contents/draft/create';
import { goBackFromEntryEditor } from '$lib/services/contents/editor/back';
import { getWorkflowErrorMessage } from '$lib/services/workflow/errors';
import { isEntryAlreadyPublished } from '$lib/services/workflow/open-authoring';
import { getUnmovedEntry } from '$lib/services/workflow/recheck';

/**
 * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
 * @import { UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Close the editor on an unpublished entry that has just left the board, because it has been
 * published, and go back to where it was opened from, as the editor’s Back button does. The editor
 * can have moved on by then: a merge can take minutes when the Git service waits for a pipeline,
 * and the draft state is shared by the whole page, so the draft open now may be another entry’s,
 * with unsaved changes. Only the given entry’s draft is closed.
 * @param {object} args Arguments.
 * @param {EntryDraftState} args.entryDraft Draft state of the editor.
 * @param {string} args.branch Workflow branch of the entry, read before it left the board.
 * @param {string} args.collectionName Collection of the entry.
 */
export const closeWorkflowEntryEditor = ({ entryDraft, branch, collectionName }) => {
  const originalEntry = /** @type {UnpublishedEntry | undefined} */ (
    entryDraft.current?.originalEntry
  );

  if (originalEntry?.workflow?.pullRequest.branch === branch) {
    entryDraft.current = null;
    goBackFromEntryEditor(collectionName);
  }
};

/**
 * Handle an error from changing the status of the entry open in the editor, if it says that the
 * entry has been published since: a maintainer merged an Open Authoring contributor’s request, and
 * nothing has been committed to its branch since. The entry has left the board, so the editor is
 * closed, and the global toast says why: the editor’s own controls go away with the entry. Unlike
 * publishing, a status change can be made with unsaved changes in the editor, which would be lost,
 * so the editor then stays open: saving them starts a new draft of the published entry.
 * @param {any} ex Error thrown by the status change.
 * @param {object} args Arguments.
 * @param {EntryDraftState} args.entryDraft Draft state of the editor.
 * @param {string} args.branch Workflow branch of the entry, read before the status change.
 * @param {string} args.collectionName Collection of the entry.
 * @returns {boolean} Whether the error was handled. Any other error is left to the caller.
 */
export const handleEntryAlreadyPublished = (ex, { entryDraft, branch, collectionName }) => {
  if (!isEntryAlreadyPublished(ex)) {
    return false;
  }

  if (!entryDraft.modified) {
    closeWorkflowEntryEditor({ entryDraft, branch, collectionName });
  }

  contentUpdatesToast.current = createUpdateToast({ alreadyPublished: true });

  return true;
};

/**
 * Run an Editorial Workflow action on the entry open in the editor, such as a status change or
 * publishing, once the draft has passed the validation the action calls for: an entry can be saved
 * as a draft with its required fields left empty, so it has to be checked before it moves towards
 * being published. An error is logged and turned into a message for the caller to show.
 *
 * The validation can take a while, as a custom validator may go over the network, so the action is
 * dropped if what the user acted on is no longer there: another draft has been opened, or the entry
 * has left the board or changed stage.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Unpublished entry being edited.
 * @param {EntryDraftState} args.entryDraft Draft state of the editor.
 * @param {() => Promise<boolean>} args.validate Function that validates the draft. The action isn’t
 * run unless it resolves to `true`.
 * @param {(entry: UnpublishedEntry) => Promise<unknown>} args.action Action to run, given the entry
 * as it is in the store once validated. The caller has to flag the action as under way before
 * calling this function, so nothing else gets in while the draft is being validated.
 * @param {() => boolean} [args.isStale] Function that tells, once validated, whether something else
 * makes the action no longer wanted.
 * @param {string} args.failure I18n key of the message for a failure that has no more specific
 * message. See {@link getWorkflowErrorMessage}.
 * @param {boolean} [args.closeOnSuccess] Whether to close the editor once the action has succeeded,
 * as the entry has left the board, e.g. when it has been published.
 * @param {boolean} [args.handleAlreadyPublished] Whether to close the editor if the action fails
 * because the entry has been published since it was opened. See
 * {@link handleEntryAlreadyPublished}.
 * @returns {Promise<{ blocked: boolean, skipped?: boolean, errorMessage: string | undefined }>}
 * Outcome: whether the action has been refused for the validation, whether it has been dropped as
 * outdated, and the localized message if it has failed.
 */
export const runWorkflowEditorAction = async ({
  entry,
  entryDraft,
  validate,
  action,
  isStale = () => false,
  failure,
  closeOnSuccess = false,
  handleAlreadyPublished = false,
}) => {
  // Read these up front: an entry that has been published leaves `unpublishedEntries`, and the
  // caller’s `entry` is typically derived from that store
  const { collectionName, pullRequest } = entry.workflow;
  const args = { entryDraft, branch: pullRequest.branch, collectionName };
  const draft = entryDraft.current;

  try {
    const valid = await validate();
    const currentEntry = getUnmovedEntry(entry);

    if (entryDraft.current !== draft || !currentEntry || isStale()) {
      return { blocked: false, skipped: true, errorMessage: undefined };
    }

    if (!valid) {
      return { blocked: true, errorMessage: undefined };
    }

    await action(currentEntry);

    if (closeOnSuccess) {
      closeWorkflowEntryEditor(args);
    }
  } catch (/** @type {any} */ ex) {
    // An entry published since it was opened closes the editor instead
    if (!handleAlreadyPublished || !handleEntryAlreadyPublished(ex, args)) {
      // eslint-disable-next-line no-console
      console.error(ex);

      // The action has failed after committing a change to the entry, made by a `prePublish` event
      // hook. The draft is still based on the commit before it, so the user would be told that
      // someone else has changed the entry when they try again. Unsaved changes are kept, however
      if (ex?.committedEntry && draft && entryDraft.current === draft && !entryDraft.modified) {
        recreateDraft({
          entryDraft,
          draft,
          originalEntry: ex.committedEntry,
          extraValues: draft.extraValues,
        });
      }

      return { blocked: false, errorMessage: getWorkflowErrorMessage(ex, failure) };
    }
  }

  return { blocked: false, errorMessage: undefined };
};
