<!--
  @component
  Confirmation dialog to delete a draft that only exists in this browser.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { ConfirmationDialog } from '@sveltia/ui';

  import { discardLocalDraft } from '$lib/services/contents/draft/local-drafts';

  /**
   * @import { LocalDraft } from '$lib/services/contents/draft/local-drafts';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {LocalDraft} [draft] Draft to be discarded. Set it before opening the dialog.
   */

  /** @type {Props} */
  let { open = $bindable(false), draft = undefined } = $props();
</script>

<ConfirmationDialog
  bind:open
  title={_('local_draft.discard')}
  okLabel={_('discard')}
  onOk={() => {
    discardLocalDraft(/** @type {LocalDraft} */ (draft));
  }}
>
  {_('local_draft.confirm_discarding', { values: { name: draft?.title } })}
</ConfirmationDialog>
