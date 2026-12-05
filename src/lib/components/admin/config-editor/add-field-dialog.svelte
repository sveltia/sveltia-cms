<!--
  @component
  A dialog adding a field, or a variable type of a List or Object field: its name, label and, for a
  field, its type.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Option, Select } from '@sveltia/ui';

  import AddItemDialog from '$lib/components/admin/config-editor/add-item-dialog.svelte';
  import { checkNewFieldName } from '$lib/services/config/editor/field-tree';
  import { getFieldTypeIcon, getFieldTypeOptions } from '$lib/services/config/editor/field-types';

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {boolean} isType Whether to add a variable type rather than a field.
   * @property {Record<string, any>[] | undefined} siblings Items of the list the new one goes in,
   * which tell the names already taken.
   * @property {(item: { name: string, label: string, type: string }) => void} onAdd Function
   * called with what the user has entered.
   */

  /** @type {Props} */
  let { open = $bindable(), isType, siblings, onAdd } = $props();

  let type = $state('string');

  const formId = $props.id();
</script>

<AddItemDialog
  bind:open
  title={_(isType ? 'config_editor.add_type' : 'config_editor.add_field')}
  checkName={(name) => checkNewFieldName(name, siblings)}
  invalidNameKey="invalid_field"
  onAdd={({ name, label }) => {
    onAdd({ name, label, type });
  }}
  onReset={() => {
    type = 'string';
  }}
>
  {#if !isType}
    <div role="none" class="field">
      <span role="none" id="{formId}-type-label">{_('config_editor.field_type')}</span>
      <Select
        aria-labelledby="{formId}-type-label"
        value={type}
        onChange={(event) => {
          type = event.detail.value;
        }}
      >
        {#each getFieldTypeOptions() as option (option)}
          <Option value={option} label={option} selected={type === option}>
            {#snippet startIcon()}
              <Icon name={getFieldTypeIcon(option)} />
            {/snippet}
          </Option>
        {/each}
      </Select>
    </div>
  {/if}
</AddItemDialog>
