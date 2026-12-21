<!--
  @component
  A dialog adding a field, or a variable type of a List or Object field: its name, label and, for a
  field, its type. An include of a fieldset can be added instead if there’s any to choose from.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Option, Radio, RadioGroup, Select } from '@sveltia/ui';

  import AddItemDialog from '$lib/components/admin/config-editor/add-item-dialog.svelte';
  import { checkNewFieldName } from '$lib/services/config/editor/field-tree';
  import { getFieldTypeIcon, getFieldTypeOptions } from '$lib/services/config/editor/field-types';

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {boolean} isType Whether to add a variable type rather than a field.
   * @property {Record<string, any>[] | undefined} siblings Items of the list the new one goes in,
   * which tell the names already taken.
   * @property {string[]} [fieldsets] Names of the fieldsets that can be included instead.
   * @property {(item: { name: string, label: string, type: string }) => void} onAdd Function
   * called with what the user has entered.
   * @property {(name: string) => void} [onInclude] Function called with the name of the fieldset
   * the user has chosen instead.
   */

  /** @type {Props} */
  let { open = $bindable(), isType, siblings, fieldsets = [], onAdd, onInclude } = $props();

  /** @type {'new' | 'fieldset'} */
  let kind = $state('new');
  let type = $state('string');
  // Changed as the user chooses another one
  let fieldset = $derived(fieldsets[0]);

  const isInclude = $derived(kind === 'fieldset' && !!fieldsets.length);

  const formId = $props.id();
</script>

<AddItemDialog
  bind:open
  title={_(isType ? 'config_editor.add_type' : 'config_editor.add_field')}
  checkName={(name) => checkNewFieldName(name, siblings)}
  invalidNameKey="invalid_field"
  named={!isInclude}
  onAdd={({ name, label }) => {
    if (isInclude) {
      onInclude?.(fieldset);
    } else {
      onAdd({ name, label, type });
    }
  }}
  onReset={() => {
    kind = 'new';
    type = 'string';
    [fieldset] = fieldsets;
  }}
>
  {#snippet header()}
    {#if fieldsets.length}
      <RadioGroup
        aria-label={_('config_editor.add_kind')}
        onChange={({ detail: { value } }) => {
          kind = value;
        }}
      >
        <Radio
          value="new"
          label={_(isType ? 'config_editor.new_type' : 'config_editor.new_field')}
          checked={kind === 'new'}
        />
        <Radio value="fieldset" label={_('config_editor.fieldset')} checked={kind === 'fieldset'} />
      </RadioGroup>
    {/if}
  {/snippet}
  {#if isInclude}
    <div role="none" class="field">
      <span role="none" id="{formId}-fieldset-label">{_('config_editor.fieldset')}</span>
      <Select
        aria-labelledby="{formId}-fieldset-label"
        value={fieldset}
        onChange={(event) => {
          fieldset = event.detail.value;
        }}
      >
        {#each fieldsets as option (option)}
          <Option value={option} label={option} selected={fieldset === option} />
        {/each}
      </Select>
    </div>
  {:else if !isType}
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
