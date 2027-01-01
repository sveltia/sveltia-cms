<!--
  @component
  Editor toolbar menu button that shows the Editorial Workflow status of the entry being edited, and
  offers the actions that move it to another stage. With Preview Workflow, there’s only the drafting
  stage to be in, so the status is shown as a badge.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Menu, MenuButton, Toast } from '@sveltia/ui';
  import { tick } from 'svelte';

  import EntryErrorMessages from '$lib/components/contents/details/editor/entry-error-messages.svelte';
  import ReadyDialog from '$lib/components/workflow/ready-dialog.svelte';
  import StageMenuItems from '$lib/components/workflow/stage-menu-items.svelte';
  import StatusBadge from '$lib/components/workflow/status-badge.svelte';
  import UnscheduleDialog from '$lib/components/workflow/unschedule-dialog.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getEntryErrorMessages } from '$lib/services/contents/draft/validate/reveal';
  import { env } from '$lib/services/user/env.svelte';
  import { WORKFLOW_STATUS_LABELS } from '$lib/services/workflow/constants';
  import { runWorkflowEditorAction } from '$lib/services/workflow/editor';
  import { updateWorkflowStatus } from '$lib/services/workflow/operations';
  import { needsReadyConfirmation } from '$lib/services/workflow/ready-confirmation';
  import { isUnscheduledByMove } from '$lib/services/workflow/schedule';
  import { getStageOfEntry, getStagesOfEntry } from '$lib/services/workflow/stages';
  import { canMoveToStatus } from '$lib/services/workflow/validate';

  /**
   * @import { UnpublishedEntry, WorkflowStatus } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} entry Unpublished entry being edited.
   * @property {boolean} [disabled] Whether to disable the control.
   * @property {boolean} [updating] Whether the status is being changed (bindable).
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { entry, disabled = false, updating = $bindable(false) } = $props();

  /** @type {MenuButton | undefined} */
  let menuButton = $state();
  /**
   * Control outside the menu that has asked for the status change in progress, if any, which the
   * focus is to be given back to, or moved on from once it has gone.
   * @type {HTMLElement | undefined}
   */
  let opener;
  let showErrorToast = $state(false);
  let errorMessage = $state('');
  let showValidationToast = $state(false);
  /**
   * Errors about the whole entry that have blocked the action.
   * @type {string[]}
   */
  let entryErrorMessages = $state.raw([]);
  /**
   * Stage the user has picked for an entry scheduled to be published, which moving it to cancels,
   * while they’re asked whether to go ahead.
   * @type {WorkflowStatus | undefined}
   */
  let unscheduleStatus = $state();
  let showUnscheduleDialog = $state(false);
  /**
   * Move to the ready stage the user is being asked about, with the entry as the editor has it,
   * which is what’s listed and what’s approved.
   * @type {{ status: WorkflowStatus, entry: UnpublishedEntry,
   * reviewedHeadSHA: string | undefined, draft: any } | undefined}
   */
  let readyMove = $state.raw();
  let showReadyDialog = $state(false);

  // The stages the collection is configured with, and the one the entry is in. A pull request whose
  // label isn’t among the stages is shown in the nearest earlier one
  const stages = $derived(getStagesOfEntry(entry));
  const status = $derived(getStageOfEntry(entry));
  const statusName = $derived(_(WORKFLOW_STATUS_LABELS[status]));
  // The status name alone doesn’t say what it refers to, so spell it out where there’s room. A
  // small screen only gets the name, but the accessible name keeps the prefix for context
  const qualifiedStatusName = $derived(
    _('workflow.entry_status_value', { values: { status: statusName } }),
  );

  /**
   * Change the entry’s status, which updates the label and draft state on the pull request. Taking
   * an entry scheduled to be published back for more work cancels the schedule, so the user is
   * asked first.
   * @param {WorkflowStatus} newStatus New status.
   * @param {object} [options] Options.
   * @param {boolean} [options.confirmed] Whether the user has agreed to cancel the schedule.
   * @param {typeof readyMove} [options.readyConfirmed] Move to the ready stage the user has agreed
   * to, having seen what’s published along with the entry.
   */
  const changeStatus = async (newStatus, { confirmed = false, readyConfirmed } = {}) => {
    if (newStatus === status || updating) {
      return;
    }

    if (!confirmed && isUnscheduledByMove(entry, newStatus)) {
      unscheduleStatus = newStatus;
      showUnscheduleDialog = true;

      return;
    }

    const actedEntry = entry;
    const draft = entryDraft.current;
    const openedEntry = /** @type {UnpublishedEntry | undefined} */ (draft?.originalEntry);

    // Moving to the ready stage approves the pull request, so say which commit the user has
    // reviewed, as `publishReviewedEntry()` does: the store’s entry may have a commit pushed
    // since the editor was opened. Without one, the approval is refused
    const reviewedHeadSHA = readyConfirmed
      ? readyConfirmed.reviewedHeadSHA
      : openedEntry?.workflow?.pullRequest.headSHA;

    const shownEntry = openedEntry?.workflow ? openedEntry : entry;

    if (!readyConfirmed && needsReadyConfirmation(shownEntry, newStatus)) {
      readyMove = { status: newStatus, entry: shownEntry, reviewedHeadSHA, draft };
      showReadyDialog = true;

      return;
    }

    // Set before validating, which can take a while, so a second change can’t get in
    updating = true;

    const { blocked, errorMessage: message } = await runWorkflowEditorAction({
      entry: actedEntry,
      entryDraft,
      /**
       * Check that the entry can be moved.
       * @returns {Promise<boolean>} Result.
       */
      validate: () => canMoveToStatus({ entry: actedEntry, status: newStatus, draft }),
      /**
       * Change the status.
       * @param {UnpublishedEntry} currentEntry Entry as it is in the store.
       * @returns {Promise<UnpublishedEntry>} Updated entry.
       */
      action: (currentEntry) => updateWorkflowStatus(currentEntry, newStatus, { reviewedHeadSHA }),
      failure: 'workflow.status_change_failed',
      handleAlreadyPublished: true,
    });

    updating = false;

    if (opener) {
      // Disabling or removing the control has dropped the focus, unless the user has moved on
      const { activeElement } = document;

      if (!activeElement || activeElement === document.body || activeElement === opener) {
        const target = blocked || message ? opener : menuButton;

        // Wait for the control to be enabled again
        await tick();
        target?.focus();
      }
    }

    if (blocked) {
      entryErrorMessages = getEntryErrorMessages(draft?.validities);
      showValidationToast = true;
    } else if (message) {
      errorMessage = message;
      showErrorToast = true;
    }
  };

  /**
   * Move the entry to the given stage on behalf of a control outside the menu, going through the
   * same confirmations and checks.
   * @param {WorkflowStatus} newStatus New status.
   * @param {HTMLElement} control Control that has been activated.
   */
  export const moveTo = (newStatus, control) => {
    opener = control;
    changeStatus(newStatus);
  };
</script>

{#if stages.length === 1}
  <!-- Unlike the menu button, the badge has no padding of its own, so it needs some room to stand
  apart from the buttons on either side -->
  <span role="none" class="badge">
    <StatusBadge {status} />
  </span>
{:else}
  <MenuButton
    bind:this={menuButton}
    variant="ghost"
    label={updating
      ? _('workflow.changing_status')
      : env.isLargeScreen
        ? qualifiedStatusName
        : statusName}
    disabled={disabled || updating}
    popupPosition="bottom-right"
    aria-label={updating ? _('workflow.changing_status') : qualifiedStatusName}
  >
    {#snippet popup()}
      <Menu ariaLabel={_('workflow.change_entry_status')}>
        <StageMenuItems
          {stages}
          current={status}
          onSelect={(newStatus) => {
            opener = undefined;
            changeStatus(newStatus);
          }}
        />
      </Menu>
    {/snippet}
  </MenuButton>
{/if}

<UnscheduleDialog
  bind:open={showUnscheduleDialog}
  status={unscheduleStatus}
  onOk={() => {
    changeStatus(/** @type {WorkflowStatus} */ (unscheduleStatus), { confirmed: true });
  }}
/>

<ReadyDialog
  bind:open={showReadyDialog}
  entry={readyMove?.entry}
  onOk={() => {
    const move = /** @type {NonNullable<typeof readyMove>} */ (readyMove);

    // The editor may have moved on to another entry meanwhile
    if (entryDraft.current === move.draft) {
      changeStatus(move.status, { readyConfirmed: move });
    }
  }}
/>

<Toast bind:show={showErrorToast}>
  <Alert status="error">{errorMessage}</Alert>
</Toast>

<Toast bind:show={showValidationToast}>
  <Alert status="error">
    {_('workflow.status_change_blocked')}
    <EntryErrorMessages messages={entryErrorMessages} />
  </Alert>
</Toast>

<style>
  .badge {
    display: inline-flex;
    flex: none;
    margin-inline: 8px;
  }
</style>
