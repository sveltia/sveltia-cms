<!--
  @component
  The input of an option listing objects, like the `preview_sizes` option of the editor, or names
  and objects, like the `table_columns` option of a collection: a list to add, reorder and remove
  items in, and the options of the one selected.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, TextInput } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';

  import ItemChoice from '$lib/components/admin/config-editor/item-choice.svelte';
  import ListEditor from '$lib/components/admin/config-editor/list-editor.svelte';
  import OptionRow from '$lib/components/admin/config-editor/option-row.svelte';
  import {
    canSwitchItem,
    createListItem,
    getListItemName,
    switchItem,
  } from '$lib/services/config/editor/item-list';

  /**
   * @import { Snippet } from 'svelte';
   * @import { ListItem } from '$lib/services/config/editor/item-list';
   */

  /**
   * @typedef {object} Props
   * @property {string} label Name of the option.
   * @property {ListItem[] | undefined} value Value of the option, a deep state.
   * @property {string} definition Name of the definition of the items in the JSON schema.
   * @property {string} [nameKey] Property naming an item, which a list taking strings always has.
   * @property {boolean} [text] Whether the items can be strings.
   * @property {string[]} [stringKeys] Properties a string item stands for, if more than the one
   * naming an item.
   * @property {(value: ListItem[] | undefined) => void} onChange Function called with a new list,
   * or `undefined` to leave the option out. Other changes are made to the list itself.
   * @property {Snippet<[Record<string, any>]>} options Form for the options of an object item.
   */

  /** @type {Props} */
  let {
    label,
    value,
    definition,
    nameKey = '',
    text = false,
    stringKeys = undefined,
    onChange,
    options,
  } = $props();

  const formId = $props.id();

  let selectedIndex = $state(-1);
  /** Whether to focus the name of the item just added, so it can be typed right away. */
  let focusName = false;

  const items = $derived(value ?? []);
  /** @type {ListItem | undefined} */
  const selected = $derived(items[selectedIndex]);

  /**
   * Get the name an item is listed under.
   * @param {ListItem} item Item.
   * @returns {string} Name.
   */
  const getName = (item) => getListItemName(item, nameKey) ?? _('config_editor.unnamed');

  /* v8 ignore start -- only read once an item is selected */
  const selectedName = $derived(selected !== undefined ? getName(selected) : '');
  /* v8 ignore stop */

  /**
   * Add an item to the end of the list, and select it.
   */
  const add = () => {
    const item = createListItem(definition, text);

    focusName = text;

    if (items.length) {
      items.push(item);
    } else {
      onChange([item]);
    }

    selectedIndex = items.length - 1;
  };

  /**
   * Focus the input of the name of the item just added.
   * @param {HTMLElement} element Element holding the input.
   */
  const focusInput = (element) => {
    if (focusName) {
      focusName = false;
      element.querySelector('input')?.focus();
    }
  };
</script>

<ListEditor
  {label}
  {items}
  bind:selectedIndex
  {getName}
  deleteMessage={_('config_editor.delete_item_confirm', { values: { name: selectedName } })}
  onEmpty={() => {
    onChange(undefined);
  }}
>
  {#snippet addControl()}
    <Button variant="secondary" label={_('config_editor.add_item')} onclick={add}>
      {#snippet startIcon()}
        <Icon name="add" />
      {/snippet}
    </Button>
  {/snippet}
  {#if selected !== undefined}
    <!-- Start afresh for another item, without losing the focus as a name is typed -->
    {#key isObject(selected) ? selected : selectedIndex}
      {#if text && canSwitchItem(selected, nameKey, stringKeys)}
        <ItemChoice
          name={selectedName}
          value={isObject(selected) ? selected : undefined}
          onChange={(customized) => {
            items[selectedIndex] = switchItem(selected, nameKey, customized, stringKeys);
          }}
        />
      {/if}
      {#if isObject(selected)}
        {@render options(selected)}
      {:else}
        <div role="none" {@attach focusInput}>
          <OptionRow name={nameKey} labelId="{formId}-name" required>
            <TextInput
              flex
              aria-labelledby="{formId}-name"
              spellcheck="false"
              bind:value={
                () => selected,
                (newValue) => {
                  items[selectedIndex] = newValue;
                }
              }
            />
          </OptionRow>
        </div>
      {/if}
    {/key}
  {/if}
</ListEditor>
