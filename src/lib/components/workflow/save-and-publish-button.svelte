<!--
  @component
  Editor toolbar button to save the entry and publish it right away, shown next to the Save Draft
  button with Preview Workflow and the `direct_publish` publish mode option. It asks first, as it’s
  as easy to reach as saving a draft is.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, ConfirmationDialog } from '@sveltia/ui';

  import AttachedFiles from '$lib/components/workflow/attached-files.svelte';
  import ExistingDraftNote from '$lib/components/workflow/existing-draft-note.svelte';
  import ReviewWarning from '$lib/components/workflow/review-warning.svelte';
  import UndescribedValues from '$lib/components/workflow/undescribed-values.svelte';
  import { getPublishDialogStrings } from '$lib/services/workflow/dialogs';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} [entry] Unpublished entry being edited, if it has a pull request.
   * @property {boolean} [disabled] Whether to disable the button.
   * @property {boolean} [publishing] Whether the entry is being saved and published.
   * @property {(options: { publish: boolean, skipCI: boolean }) => Promise<boolean>} save Function
   * that saves the draft.
   */

  /** @type {Props} */
  let { entry = undefined, disabled = false, publishing = false, save } = $props();

  let showDialog = $state(false);

  const dialogStrings = $derived(getPublishDialogStrings({ deletion: false }));
</script>

<Button
  variant="primary"
  label={_(publishing ? 'publishing' : 'publish')}
  aria-label={dialogStrings.title}
  {disabled}
  onclick={() => {
    showDialog = true;
  }}
/>

<ConfirmationDialog
  bind:open={showDialog}
  title={dialogStrings.title}
  okLabel={dialogStrings.label}
  onOk={() => {
    // A change published directly has to be deployed, whatever the `skip_ci` option says
    save({ publish: true, skipCI: false });
  }}
>
  {dialogStrings.message}
  {#if entry}
    <ReviewWarning pullRequest={entry.workflow.pullRequest} />
    <ExistingDraftNote {entry} />
    <AttachedFiles {entry} />
    <UndescribedValues {entry} />
  {/if}
</ConfirmationDialog>
