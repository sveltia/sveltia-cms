<!--
  @component
  Editor toolbar button to save and publish the entry being edited, shown once it’s ready to be
  published. It saves the entry while there are unsaved changes, as only what’s saved is published,
  and publishes it otherwise, with the other action in the menu. With Sveltia CMS Additions, the
  menu also offers to schedule publishing.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, ConfirmationDialog, Menu, MenuItem, Toast } from '@sveltia/ui';

  import SaveButton from '$lib/components/common/save-button.svelte';
  import EntryErrorMessages from '$lib/components/contents/details/editor/entry-error-messages.svelte';
  import AttachedFiles from '$lib/components/workflow/attached-files.svelte';
  import CompareWithPublishedButton from '$lib/components/workflow/compare-with-published-button.svelte';
  import ExistingDraftNote from '$lib/components/workflow/existing-draft-note.svelte';
  import ExternalReviewButton from '$lib/components/workflow/external-review-button.svelte';
  import ReviewWarning from '$lib/components/workflow/review-warning.svelte';
  import SaveAndPublishMenuItem from '$lib/components/workflow/save-and-publish-menu-item.svelte';
  import UndescribedValues from '$lib/components/workflow/undescribed-values.svelte';
  import { getAdditions } from '$lib/services/app/additions';
  import { preventBrowserSave, SAVE_SHORTCUT } from '$lib/services/app/shortcuts';
  import { getCollection } from '$lib/services/contents/collection';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getEntryErrorMessages } from '$lib/services/contents/draft/validate/reveal';
  import {
    checkPublishedVersion,
    getPublishAction,
    publishingBranches,
  } from '$lib/services/workflow';
  import { getPublishDialogStrings } from '$lib/services/workflow/dialogs';
  import { runWorkflowEditorAction } from '$lib/services/workflow/editor';
  import { publishReviewedEntry } from '$lib/services/workflow/operations';
  import { canPublish } from '$lib/services/workflow/validate';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} entry Unpublished entry being edited.
   * @property {boolean} [disabled] Whether to disable the control.
   * @property {boolean} [modified] Whether the draft has unsaved changes. Publishing would merge
   * the pull request as it stands and throw those changes away, so the control saves them first.
   * It doesn’t apply to a removal, which has no content to save or publish.
   * @property {(options?: { publish?: boolean, skipCI?: boolean }) => Promise<boolean>} save
   * Function that saves the draft, and publishes it as well if asked, resolving to whether it was
   * saved.
   * @property {string} [saveLabel] Label of the Save button, which says when a save is in progress.
   * @property {boolean} [saving] Whether a save is in progress, which the icon on the Save button
   * of a small screen shows.
   * @property {boolean} [directPublish] Whether the changes can be saved and published in one go.
   * @property {boolean} [directPublishBlocked] Whether that’s disabled, because an entry that would
   * be published along with this one has to be reviewed.
   * @property {boolean} [separateSave] Whether the Save button is a control of its own next to this
   * one, so it isn’t offered in the menu.
   * @property {boolean} [hideButton] Whether to leave the button out, while another one publishes
   * the entry. The dialogs it has opened are kept.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let {
    entry,
    disabled = false,
    modified = false,
    save,
    saveLabel = _('save'),
    saving = false,
    directPublish = false,
    directPublishBlocked = false,
    separateSave = false,
    hideButton = false,
  } = $props();

  /** @type {{ show: () => void } | undefined} */
  let scheduleDialog = $state();
  let showPublishDialog = $state(false);
  let showErrorToast = $state(false);
  /** Message the error toast shows, which says why publishing has failed if it can. */
  let errorMessage = $state('');
  let showValidationToast = $state(false);
  /**
   * Errors about the whole entry that have blocked the action.
   * @type {string[]}
   */
  let entryErrorMessages = $state.raw([]);
  /**
   * Branch of the entry being validated or published from this control. Keyed by branch, as the
   * editor can move on to another entry meanwhile.
   */
  let runningBranch = $state('');

  // Publishing a removal is what deletes the entry, so the control is presented as Delete
  const deletion = $derived(entry.workflow.status === 'pending_deletion');
  // Reviewing the changes field by field needs a published version to compare with, and there are
  // no changes to review in a removal
  const canCompare = $derived(!deletion && checkPublishedVersion(entry));
  const dialogStrings = $derived(getPublishDialogStrings({ deletion }));
  // The service records the merge in flight, rather than this component: a merge can take minutes
  // and outlive the editor, and the control stays disabled when the entry is reopened meanwhile
  const merging = $derived(publishingBranches.current.includes(entry.workflow.pullRequest.branch));
  // The validation before the merge can take a while too
  const publishing = $derived(runningBranch === entry.workflow.pullRequest.branch || merging);
  // Only a user who can merge the pull request gets the control, once the entry is ready. A pull
  // request merged on the Git service instead gets a link to it
  const publishAction = $derived(
    getPublishAction(entry, getCollection(entry.workflow.collectionName)),
  );

  const additions = $derived(getAdditions());
  const schedulingOffered = $derived(!!additions?.canSchedule());
  // A removal has nothing to save, and a merge in flight can’t take any more changes
  const saveFirst = $derived(modified && !deletion && !merging);
  const buttonProps = $derived({
    saving,
    keepLabel: !saveFirst,
    disabled: disabled || (publishing && !saveFirst),
    ...(saveFirst
      ? {
          label: saveLabel,
          keyShortcuts: SAVE_SHORTCUT,
          /**
           * Save the entry.
           */
          onclick: () => {
            save();
          },
        }
      : {
          label: publishing && !deletion ? _('publishing') : dialogStrings.label,
          'aria-label': dialogStrings.title,
          /**
           * Ask whether to publish the entry.
           */
          onclick: () => {
            showPublishDialog = true;
          },
        }),
  });

  /**
   * Keep the browser from offering to save the page when the shortcut is pressed with nothing to
   * save, which the Save button would do if it were there.
   * @param {KeyboardEvent} event `keydown` event.
   */
  const onkeydown = (event) => {
    if (publishAction === 'publish' && !deletion && !saveFirst) {
      preventBrowserSave(event);
    }
  };

  /**
   * Publish the entry by merging the pull request, then go back to the entry list.
   */
  const publish = async () => {
    /* v8 ignore next 3 -- the dialog’s button is disabled meanwhile */
    if (publishing) {
      return;
    }

    const actedEntry = entry;
    const { branch } = actedEntry.workflow.pullRequest;

    // Set before validating, so a second publish can’t get in
    runningBranch = branch;

    const draft = entryDraft.current;
    const reviewed = draft?.originalEntry;

    const { blocked, errorMessage: message } = await runWorkflowEditorAction({
      entry: actedEntry,
      entryDraft,
      /**
       * Check that the entry can be published.
       * @returns {Promise<boolean>} Result.
       */
      validate: () => canPublish({ entry: actedEntry, draft }),
      /**
       * Merge the pull request, pinned to the version the editor showed.
       * @param {UnpublishedEntry} currentEntry Entry as it is in the store.
       * @returns {Promise<UnpublishedEntry>} Published entry.
       */
      action: (currentEntry) => publishReviewedEntry(currentEntry, reviewed),
      /**
       * Check whether changes have been made meanwhile, which publishing would throw away.
       * @returns {boolean} Result.
       */
      isStale: () => saveFirst,
      failure: 'workflow.publishing_entry_failed',
      closeOnSuccess: true,
    });

    if (runningBranch === branch) {
      runningBranch = '';
    }

    if (blocked) {
      entryErrorMessages = getEntryErrorMessages(draft?.validities);
      showValidationToast = true;
    } else if (message) {
      errorMessage = message;
      showErrorToast = true;
    }
  };
</script>

<svelte:window {onkeydown} />

{#if hideButton}
  <!-- Published by another button for now -->
{:else if publishAction === 'publish'}
  {#if (!deletion && !separateSave) || schedulingOffered}
    <SaveButton {...buttonProps}>
      {#snippet popup()}
        <Menu>
          {#if saveFirst && directPublish}
            <SaveAndPublishMenuItem blocked={directPublishBlocked} {save} />
          {:else if saveFirst}
            <MenuItem label={dialogStrings.label} disabled />
          {:else if !deletion && !separateSave}
            <MenuItem label={saveLabel} disabled />
          {/if}
          {#if schedulingOffered}
            <MenuItem
              label={_(
                additions?.isSchedulePending(entry)
                  ? 'additions.schedules.reschedule'
                  : 'additions.schedules.schedule',
              )}
              disabled={saveFirst}
              onclick={() => {
                scheduleDialog?.show();
              }}
            />
          {/if}
        </Menu>
      {/snippet}
    </SaveButton>
  {:else}
    <SaveButton {...buttonProps} />
  {/if}
{:else if publishAction === 'review'}
  <ExternalReviewButton pullRequest={entry.workflow.pullRequest} {disabled} />
{/if}

{#if additions}
  <additions.ScheduleDialog {entry} {save} bind:this={scheduleDialog} />
{/if}

<ConfirmationDialog
  bind:open={showPublishDialog}
  title={dialogStrings.title}
  okLabel={dialogStrings.label}
  okDisabled={saveFirst || publishing}
  onOk={() => {
    publish();
  }}
>
  {dialogStrings.message}
  <ReviewWarning pullRequest={entry.workflow.pullRequest} />
  <ExistingDraftNote {entry} />
  {#if canCompare}
    <CompareWithPublishedButton variant="tertiary" />
  {/if}
  <AttachedFiles {entry} />
  <UndescribedValues {entry} />
</ConfirmationDialog>

<Toast bind:show={showErrorToast}>
  <Alert status="error">{errorMessage}</Alert>
</Toast>

<Toast bind:show={showValidationToast}>
  <Alert status="error">
    {_('workflow.publish_blocked')}
    <EntryErrorMessages messages={entryErrorMessages} />
  </Alert>
</Toast>
