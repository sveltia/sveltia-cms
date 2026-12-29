<!--
  @component
  The input of an option listing the properties of an image, a page or a date, like the `fields`
  option of an Image, SEO or DateTime field: a list to add, reorder and remove properties in, and
  the options of the one selected. The fields and fieldsets an SEO field can also have are edited
  in the field tree.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Menu, MenuButton, MenuItem } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';

  import ItemChoice from '$lib/components/admin/config-editor/item-choice.svelte';
  import ListEditor from '$lib/components/admin/config-editor/list-editor.svelte';
  import {
    createPropertyList,
    customizeItem,
    getAvailableProperties,
    getItemName,
    isFieldItem,
  } from '$lib/services/config/editor/properties';

  /**
   * @import { Snippet } from 'svelte';
   * @import { PropertyItem } from '$lib/services/config/editor/properties';
   */

  /**
   * @typedef {object} Props
   * @property {string} label Name of the option.
   * @property {PropertyItem[] | undefined} value Value of the option, a deep state.
   * @property {string[] | undefined} properties Names of the properties that can be listed,
   * which the schema always has.
   * @property {(value: PropertyItem[] | undefined) => void} onChange Function called with a new
   * list, or `undefined` to leave the option out. Other changes are made to the list itself.
   * @property {Snippet<[Record<string, any>]>} options Form for the options of a property.
   */

  /** @type {Props} */
  let { label, value, properties, onChange, options } = $props();

  let selectedIndex = $state(-1);

  const items = $derived(value ?? []);
  const available = $derived(getAvailableProperties(items, /** @type {string[]} */ (properties)));
  /** @type {PropertyItem | undefined} */
  const selected = $derived(items[selectedIndex]);
  /* v8 ignore start -- only read once an item is selected */
  const selectedName = $derived(selected !== undefined ? getItemName(selected) : '');
  /* v8 ignore stop */

  /**
   * Add a property to the end of the list, and select it.
   * @param {string} property Property.
   */
  const add = (property) => {
    if (items.length) {
      items.push(property);
    } else {
      onChange(createPropertyList(property, /** @type {string[]} */ (properties)));
    }

    // It’s not the last one if it’s among those the new list starts with
    selectedIndex = items.lastIndexOf(property);
  };
</script>

<ListEditor
  {label}
  {items}
  bind:selectedIndex
  getName={getItemName}
  deleteMessage={_('config_editor.delete_field_confirm', { values: { name: selectedName } })}
  onEmpty={() => {
    onChange(undefined);
  }}
>
  {#snippet addControl()}
    <MenuButton
      variant="secondary"
      label={_('config_editor.add_item')}
      disabled={!available.length}
      popupPosition="bottom-left"
    >
      {#snippet startIcon()}
        <Icon name="add" />
      {/snippet}
      {#snippet popup()}
        <Menu ariaLabel={_('config_editor.add_item')}>
          {#each available as property (property)}
            <MenuItem
              label={property}
              onclick={() => {
                add(property);
              }}
            />
          {/each}
        </Menu>
      {/snippet}
    </MenuButton>
  {/snippet}
  {#if selected !== undefined && isFieldItem(selected)}
    <p>{_('config_editor.edit_in_field_list')}</p>
  {:else if selected !== undefined}
    {#key selectedIndex}
      <ItemChoice
        name={selectedName}
        value={isObject(selected) ? selected : undefined}
        onChange={(customized) => {
          items[selectedIndex] = customizeItem(selected, customized);
        }}
      />
      {#if isObject(selected)}
        {@render options(selected)}
      {/if}
    {/key}
  {/if}
</ListEditor>
