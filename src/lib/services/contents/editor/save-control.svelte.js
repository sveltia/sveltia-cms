import { goto } from '$lib/services/app/navigation';
import { recreateDraft } from '$lib/services/contents/draft/create';
import { goBackFromEntryEditor } from '$lib/services/contents/editor/back';
import { saveEntryDraftFlow } from '$lib/services/contents/editor/save';
import { prefs } from '$lib/services/user/prefs.svelte';

/**
 * @import { EntryConflict } from '$lib/services/contents/draft/save/conflict';
 * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
 * @import { UnpublishedEntry, WorkflowStatus } from '$lib/types/private';
 */

/**
 * Options of {@link SaveControl.save}.
 * @typedef {object} SaveOptions
 * @property {boolean} [skipCI] Whether to disable automatic deployments for the change.
 * @property {boolean} [overwrite] Whether to save over someone else’s change to the entry, once
 * the user has been asked.
 * @property {boolean} [publish] Whether to publish the entry along with the save, bypassing the
 * review.
 */

/**
 * State of saving the entry draft from the editor toolbar, including the dialogs and the toast that
 * can follow a save, created with {@link createSaveControl}.
 * @typedef {object} SaveControl
 * @property {boolean} saving Whether a save is in progress.
 * @property {boolean} publishing Whether the entry being saved is also being published, bypassing
 * the review.
 * @property {boolean} showValidationToast Whether the validation error toast is shown. It can be
 * bound to.
 * @property {number} errorCount Number of invalid fields when the last save failed validation.
 * @property {string[]} entryErrorMessages Messages of the errors about the whole entry when the
 * last save failed validation.
 * @property {boolean} showReviewDialog Whether the review prompt is open. It can be bound to.
 * @property {WorkflowStatus | undefined} reviewStage Stage the review prompt offers to move the
 * entry just saved to.
 * @property {UnpublishedEntry | undefined} reviewEntry Entry the review prompt is about.
 * @property {boolean} showConflictDialog Whether the conflict dialog is open. It can be bound to.
 * @property {EntryConflict | undefined} conflict Someone else’s change to the entry that the last
 * save attempt would have overwritten.
 * @property {boolean} showErrorDialog Whether the error dialog is open. It can be bound to.
 * @property {string} errorMessage Message shown in the error dialog.
 * @property {(options?: SaveOptions) => Promise<boolean>} save Save the entry draft, resolving to
 * whether the entry has been saved. It can be passed around on its own.
 * @property {(sendForReview: boolean) => void} settleReview Answer the review prompt. Only the
 * first answer counts.
 * @property {() => Promise<boolean>} overwrite Repeat the save that hit a conflict, saving over
 * someone else’s change.
 */

/**
 * Check whether the editor is to be closed once the entry is saved.
 * @returns {boolean} Result.
 */
const isCloseOnSaveEnabled = () => prefs.closeOnSave ?? true;

/**
 * Create the state of saving the entry draft from the editor toolbar. Use it in a component.
 * @param {object} args Arguments.
 * @param {EntryDraftState} args.entryDraft Entry draft state. Its `current` draft is saved.
 * @param {() => boolean} args.useWorkflow Function that tells whether the entry is saved to a pull
 * request. It’s called once the entry is saved, as saving it may have opened a pull request.
 * @returns {SaveControl} State.
 */
export const createSaveControl = ({ entryDraft, useWorkflow }) => {
  let saving = $state(false);
  let publishing = $state(false);
  let showValidationToast = $state(false);
  // Number of invalid fields when the last save failed validation. A snapshot rather than a live
  // count: the fields are revalidated as they’re corrected, and a toast counting down to “0 fields
  // have errors” while it’s still on screen would be confusing
  let errorCount = $state(0);
  /** @type {string[]} */
  let entryErrorMessages = $state.raw([]);
  let showReviewDialog = $state(false);
  /** @type {WorkflowStatus | undefined} */
  let reviewStage = $state();
  /** @type {UnpublishedEntry | undefined} */
  let reviewEntry = $state.raw();
  /**
   * Resolver for the review prompt, so the save can wait for the answer.
   * @type {((sendForReview: boolean) => void) | undefined}
   */
  let resolveReviewPrompt;
  let showConflictDialog = $state(false);
  /**
   * Someone else’s change to the entry that the last save attempt would have overwritten, along
   * with the options of that attempt, so the save can be repeated as asked once the user agrees.
   * @type {{ conflict: EntryConflict, skipCI: boolean | undefined, publish: boolean } | undefined}
   */
  let saveConflict = $state();
  let showErrorDialog = $state(false);
  let errorMessage = $state('');

  /**
   * Ask whether the entry just saved should be moved to the given stage, e.g. handed over for
   * review, and wait for the answer.
   * @param {WorkflowStatus} stage Next stage.
   * @param {UnpublishedEntry} entry Entry just saved.
   * @returns {Promise<boolean>} `true` if the user wants to move it.
   */
  const askForReview = (stage, entry) =>
    new Promise((resolve) => {
      reviewStage = stage;
      reviewEntry = entry;
      resolveReviewPrompt = resolve;
      showReviewDialog = true;
    });

  /**
   * Show the error dialog with the given message.
   * @param {string} message Message.
   */
  const showError = (message) => {
    showErrorDialog = true;
    errorMessage = message;
  };

  /**
   * Save the entry draft.
   * @param {SaveOptions} [options] Options.
   * @returns {Promise<boolean>} Whether the entry has been saved.
   */
  const save = async ({ skipCI = undefined, overwrite = false, publish = false } = {}) => {
    const draft = entryDraft.current;

    if (!draft?.collection) {
      return false;
    }

    saving = true;
    publishing = publish;

    let saved = false;

    try {
      const outcome = await saveEntryDraftFlow({
        entryDraft,
        useWorkflow,
        skipCI,
        overwrite,
        publish,
        askForReview,
        closeOnSave: isCloseOnSaveEnabled,
      });

      if (outcome.type === 'saved') {
        saved = true;

        if (outcome.statusError !== undefined) {
          showError(outcome.statusError);
        }

        if (outcome.path) {
          goto(outcome.path, { replaceState: true, notifyChange: false });
        }

        if (outcome.next === 'close') {
          goBackFromEntryEditor(draft.collection.name);
          entryDraft.current = null;
        } else if (outcome.next === 'reset') {
          recreateDraft({
            entryDraft,
            draft,
            originalEntry: outcome.savedEntry,
            extraValues: draft.extraValues,
          });
        }
      } else if (outcome.type === 'invalid') {
        ({ errorCount, entryErrorMessages } = outcome);
        showValidationToast = true;
      } else if (outcome.type === 'conflict') {
        // Someone else has changed the entry since it was opened; let the user decide
        saveConflict = { conflict: outcome.conflict, skipCI, publish };
        showConflictDialog = true;
      } else if (outcome.type === 'error') {
        showError(outcome.message);
      }
    } finally {
      saving = false;
      publishing = false;
    }

    return saved;
  };

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described above */
    get saving() {
      return saving;
    },
    get publishing() {
      return publishing;
    },
    get showValidationToast() {
      return showValidationToast;
    },
    set showValidationToast(value) {
      showValidationToast = value;
    },
    get errorCount() {
      return errorCount;
    },
    get entryErrorMessages() {
      return entryErrorMessages;
    },
    get showReviewDialog() {
      return showReviewDialog;
    },
    set showReviewDialog(value) {
      showReviewDialog = value;
    },
    get reviewStage() {
      return reviewStage;
    },
    get reviewEntry() {
      return reviewEntry;
    },
    get showConflictDialog() {
      return showConflictDialog;
    },
    set showConflictDialog(value) {
      showConflictDialog = value;
    },
    get conflict() {
      return saveConflict?.conflict;
    },
    get showErrorDialog() {
      return showErrorDialog;
    },
    set showErrorDialog(value) {
      showErrorDialog = value;
    },
    get errorMessage() {
      return errorMessage;
    },
    /* eslint-enable jsdoc/require-jsdoc */
    save,
    /**
     * Answer the review prompt.
     * @param {boolean} sendForReview Whether to move the entry to the offered stage.
     */
    settleReview: (sendForReview) => {
      resolveReviewPrompt?.(sendForReview);
    },
    /**
     * Repeat the save that hit a conflict, saving over someone else’s change.
     * @returns {Promise<boolean>} Whether the entry has been saved.
     */
    overwrite: () =>
      save({ skipCI: saveConflict?.skipCI, overwrite: true, publish: saveConflict?.publish }),
  };
};
