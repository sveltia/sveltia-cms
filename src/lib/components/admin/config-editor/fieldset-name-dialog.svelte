<!--
  @component
  A dialog asking for the name of a fieldset, to add one or rename it.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import AddItemDialog from '$lib/components/admin/config-editor/add-item-dialog.svelte';
  import { checkNewFieldsetName } from '$lib/services/config/editor/fieldsets';

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   * @property {string} [currentName] Name of the fieldset to rename. If omitted, the dialog is for
   * a new one.
   * @property {(name: string) => void} onSubmit Function called with the name entered.
   */

  /** @type {Props} */
  let { open = $bindable(), config, currentName, onSubmit } = $props();
</script>

<AddItemDialog
  bind:open
  title={_(currentName ? 'config_editor.rename_fieldset' : 'config_editor.add_fieldset')}
  okLabel={currentName ? _('rename') : undefined}
  initialName={currentName}
  labeled={false}
  checkName={(name) => (name === currentName ? undefined : checkNewFieldsetName(name, config))}
  invalidNameKey="invalid_field"
  onAdd={({ name }) => {
    onSubmit(name);
  }}
/>
