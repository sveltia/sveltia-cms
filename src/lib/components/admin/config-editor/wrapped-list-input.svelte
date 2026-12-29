<!--
  @component
  The input of an option that is a list of items, or an object holding the list along with other
  options, like the `view_filters` option of a collection: a list to choose the default, **List**
  for the list on its own, or **Custom** for the object, whose own form the containing form shows.
  The items are carried over as the choice changes, and the user is asked first if something would
  be lost.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Option, Select } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';

  import DiscardDialog from '$lib/components/admin/config-editor/discard-dialog.svelte';
  import ItemsInput from '$lib/components/admin/config-editor/items-input.svelte';
  import {
    fromWrappedList,
    isEmptyOption,
    toWrappedList,
  } from '$lib/services/config/editor/item-list';
  import {
    CHOICE_LIST_VALUE,
    CHOICE_OBJECT_VALUE,
  } from '$lib/services/config/editor/option-values';

  /**
   * @import { Snippet } from 'svelte';
   * @import { Conversion } from '$lib/services/config/editor/item-list';
   * @import { SchemaFormInput } from '$lib/services/config/editor/schema-input';
   */

  /**
   * @typedef {object} Props
   * @property {string} labelId ID of the element labeling the inputs.
   * @property {string} label Name of the option.
   * @property {any} value Value of the option: a list, an object or `undefined`, a deep state.
   * @property {string} listKey Property of the object holding the list.
   * @property {boolean} stringList Whether the object’s list takes strings only.
   * @property {SchemaFormInput} item Input of the list on its own.
   * @property {(value: any) => void} onChange Function called with the new value, or `undefined`
   * to leave the option out. Other changes are made to the value itself.
   * @property {Snippet<[Record<string, any>]>} options Form for the options of an item of the list.
   */

  /** @type {Props} */
  let { labelId, label, value, listKey, stringList, item, onChange, options } = $props();

  /**
   * Whether the list was chosen, which keeps it shown while it’s empty, when the option is left
   * out.
   */
  let listChosen = $state(false);
  /**
   * Change waiting to be confirmed, as something would be lost.
   * @type {{ mode: string, value: any } | undefined}
   */
  let pending = $state.raw();
  let showDialog = $state(false);
  /** Changed as a change is declined, so the list shows the previous choice again. */
  let revision = $state(0);

  /**
   * Get the choice the value stands for.
   * @returns {string} Choice.
   */
  const getMode = () => {
    if (Array.isArray(value)) {
      return CHOICE_LIST_VALUE;
    }

    if (isObject(value)) {
      return CHOICE_OBJECT_VALUE;
    }

    return listChosen ? CHOICE_LIST_VALUE : '';
  };

  const mode = $derived(getMode());
  const itemDefinition = $derived(/** @type {string} */ (item.definition));

  /**
   * Get the value of the option for another choice.
   * @param {string} newMode Choice.
   * @returns {Conversion} Value, and whether nothing is lost.
   */
  const convert = (newMode) => {
    const args = { listKey, stringList, nameKey: /** @type {string} */ (item.nameKey) };

    if (newMode === CHOICE_OBJECT_VALUE) {
      return toWrappedList(value, args);
    }

    if (newMode === CHOICE_LIST_VALUE && isObject(value)) {
      return fromWrappedList(value, args);
    }

    return { value: undefined, lossless: isEmptyOption(value) };
  };

  /**
   * Apply a choice.
   * @param {string} newMode Choice.
   * @param {any} newValue Value.
   */
  const apply = (newMode, newValue) => {
    listChosen = newMode === CHOICE_LIST_VALUE;
    onChange(newValue);
  };
</script>

<div role="none" class="wrapped">
  {#key revision}
    <Select
      aria-labelledby={labelId}
      value={mode}
      onChange={(event) => {
        const newMode = event.detail.value;

        // The list reports its value as it’s shown, which mustn’t change anything
        if (newMode === mode) {
          return;
        }

        const result = convert(newMode);

        if (result.lossless) {
          apply(newMode, result.value);
        } else {
          pending = { mode: newMode, value: result.value };
          showDialog = true;
        }
      }}
    >
      <Option value="" label={_('config_editor.default')} selected={mode === ''} />
      <Option
        value={CHOICE_LIST_VALUE}
        label={_('config_editor.list')}
        selected={mode === CHOICE_LIST_VALUE}
      />
      <Option
        value={CHOICE_OBJECT_VALUE}
        label={_('config_editor.custom')}
        selected={mode === CHOICE_OBJECT_VALUE}
      />
    </Select>
  {/key}
  {#if mode === CHOICE_LIST_VALUE}
    <ItemsInput
      {label}
      {value}
      definition={itemDefinition}
      nameKey={item.nameKey}
      text={item.text}
      stringKeys={item.stringKeys}
      onChange={(newValue) => {
        apply(CHOICE_LIST_VALUE, newValue);
      }}
      {options}
    />
  {/if}
</div>

<DiscardDialog
  bind:open={showDialog}
  name={label}
  onOk={() => {
    const { mode: newMode, value: newValue } = /** @type {{ mode: string, value: any }} */ (
      pending
    );

    apply(newMode, newValue);
  }}
  onCancel={() => {
    revision += 1;
  }}
/>

<style>
  .wrapped {
    display: flex;
    flex: auto;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;

    :global(> .wrapper) {
      align-self: stretch;
    }
  }
</style>
