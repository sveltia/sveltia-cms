<!--
  @component
  Dialog asking whether to go ahead with moving an entry back to an earlier stage when that cancels
  the publish scheduled for it with Sveltia CMS Additions. See `isUnscheduledByMove()`.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { ConfirmationDialog } from '@sveltia/ui';

  import { WORKFLOW_STATUS_LABELS } from '$lib/services/workflow/constants';

  /**
   * @import { WorkflowStatus } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to show the dialog.
   * @property {WorkflowStatus | undefined} status Stage the entry is being moved to, set by the
   * time the dialog is shown.
   * @property {() => void} onOk Function called when the user agrees.
   * @property {() => void} [onCancel] Function called when the user doesn’t, however the dialog was
   * dismissed: Cancel, the close button or Escape.
   */

  /** @type {Props} */
  let { open = $bindable(false), status, onOk, onCancel = undefined } = $props();
</script>

<ConfirmationDialog
  bind:open
  title={_('additions.schedules.move_dialog_title')}
  okLabel={_('additions.schedules.move_and_unschedule')}
  {onOk}
  onClose={({ detail: { returnValue } }) => {
    if (returnValue !== 'ok') {
      onCancel?.();
    }
  }}
>
  {_('additions.schedules.move_dialog_message', {
    values: { status: _(WORKFLOW_STATUS_LABELS[/** @type {WorkflowStatus} */ (status)]) },
  })}
</ConfirmationDialog>
