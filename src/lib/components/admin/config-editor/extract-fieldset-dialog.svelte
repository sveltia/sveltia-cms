<!--
  @component
  A dialog moving some fields, or variable types, of a list to a new fieldset: the name of the
  fieldset and the fields to move.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Checkbox, CheckboxGroup } from '@sveltia/ui';

  import AddItemDialog from '$lib/components/admin/config-editor/add-item-dialog.svelte';
  import { getItemLabel } from '$lib/services/config/editor/collections';
  import { checkNewFieldsetName } from '$lib/services/config/editor/fieldsets';

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   * @property {Record<string, any>[]} items Fields or variable types that can be moved.
   * @property {Record<string, any>[]} initialItems Those checked at first. Give another list to
   * start afresh.
   * @property {(args: { name: string, items: Record<string, any>[] }) => void} onExtract Function
   * called with the name entered and the items checked.
   */

  /** @type {Props} */
  let { open = $bindable(), config, items, initialItems, onExtract } = $props();

  // Changed as the user checks the items
  let checkedItems = $derived(initialItems);

  const formId = $props.id();
</script>

<AddItemDialog
  bind:open
  title={_('config_editor.extract_fieldset')}
  okLabel={_('config_editor.extract')}
  labeled={false}
  checkName={(name) => checkNewFieldsetName(name, config)}
  invalidNameKey="invalid_field"
  valid={!!checkedItems.length}
  onAdd={({ name }) => {
    onExtract({ name, items: checkedItems });
  }}
>
  {#snippet children({ submitted })}
    <div role="none" class="field">
      <span role="none" id="{formId}-items-label">{_('config_editor.fields_to_extract')}</span>
      <CheckboxGroup aria-labelledby="{formId}-items-label" orientation="vertical">
        {#each items as item (item)}
          <Checkbox
            label={getItemLabel(item)}
            checked={checkedItems.includes(item)}
            onChange={({ detail: { checked } }) => {
              checkedItems = checked
                ? [...checkedItems, item]
                : checkedItems.filter((checkedItem) => checkedItem !== item);
            }}
          />
        {/each}
      </CheckboxGroup>
      {#if submitted && !checkedItems.length}
        <div role="alert" class="error">{_('config_editor.fields_to_extract_error')}</div>
      {/if}
    </div>
  {/snippet}
</AddItemDialog>
