<!--
  @component
  The dialog asking before a change of an option that would lose some of its settings.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { ConfirmationDialog } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {string} name Option name.
   * @property {() => void} onOk Function called once the change is confirmed.
   * @property {() => void} onCancel Function called once it’s declined.
   */

  /** @type {Props} */
  let { open = $bindable(false), name, onOk, onCancel } = $props();
</script>

<ConfirmationDialog
  bind:open
  title={_('config_editor.discard_settings')}
  okLabel={_('discard')}
  {onOk}
  onClose={(event) => {
    if (event.detail.returnValue !== 'ok') {
      onCancel();
    }
  }}
>
  {_('config_editor.discard_settings_confirm', { values: { name } })}
</ConfirmationDialog>
