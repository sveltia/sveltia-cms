<!--
  @component
  Dialog asking whether to mark an entry ready, which approves its pull request, listing what’s
  published along with it, and the changes to values the editor doesn’t show. See
  `needsReadyConfirmation()`.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { ConfirmationDialog } from '@sveltia/ui';

  import AttachedFiles from '$lib/components/workflow/attached-files.svelte';
  import UndescribedValues from '$lib/components/workflow/undescribed-values.svelte';
  import { hasAttachments } from '$lib/services/workflow/ready-confirmation';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to show the dialog.
   * @property {UnpublishedEntry | undefined} entry Entry being marked ready, set by the time the
   * dialog is shown.
   * @property {() => void} onOk Function called when the user agrees.
   * @property {() => void} [onCancel] Function called when the user doesn’t, however the dialog was
   * dismissed: Cancel, the close button or Escape.
   */

  /** @type {Props} */
  let { open = $bindable(false), entry, onOk, onCancel = undefined } = $props();
</script>

<ConfirmationDialog
  bind:open
  title={_('workflow.mark_as_ready')}
  okLabel={_('workflow.mark_as_ready')}
  {onOk}
  onClose={({ detail: { returnValue } }) => {
    if (returnValue !== 'ok') {
      onCancel?.();
    }
  }}
>
  {_(
    entry && !hasAttachments(entry)
      ? 'workflow.confirm_marking_as_ready_with_values'
      : 'workflow.confirm_marking_as_ready_with_attachments',
  )}
  {#if entry}
    <AttachedFiles {entry} />
    <UndescribedValues {entry} />
  {/if}
</ConfirmationDialog>
