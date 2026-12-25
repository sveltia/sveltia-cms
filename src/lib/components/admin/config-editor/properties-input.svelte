<!--
  @component
  The input of an option listing the properties of an image, a page or a date, like the `fields`
  option of an Image, SEO or DateTime field: a list to add, reorder and remove properties in, and
  the options of the one selected. The fields and fieldsets an SEO field can also have are edited
  in the field tree.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Listbox, Menu, MenuButton, MenuItem, Option } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';

  import ChoiceInput from '$lib/components/admin/config-editor/choice-input.svelte';
  import ListToolbar from '$lib/components/admin/config-editor/list-toolbar.svelte';
  import { createListDrag } from '$lib/services/config/editor/drag.svelte';
  import {
    getIndexAfterMove,
    moveListItemBy,
    moveListItemTo,
  } from '$lib/services/config/editor/list';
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

  const formId = $props.id();

  let selectedIndex = $state(-1);

  const items = $derived(value ?? []);
  const available = $derived(getAvailableProperties(items, /** @type {string[]} */ (properties)));
  /** @type {PropertyItem | undefined} */
  const selected = $derived(items[selectedIndex]);
  /* v8 ignore start -- only read once an item is selected */
  const selectedName = $derived(selected !== undefined ? getItemName(selected) : '');
  /* v8 ignore stop */

  // Properties can be dragged within the list
  const drag = createListDrag({
    // eslint-disable-next-line jsdoc/require-jsdoc
    onMove: (list, from, to) => {
      moveListItemTo(list, from, to);
      selectedIndex = getIndexAfterMove(selectedIndex, from, to);
    },
  });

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

<div role="group" class="wrapper" aria-label={label}>
  <ListToolbar
    ariaLabel={label}
    index={selected !== undefined ? selectedIndex : -1}
    length={items.length}
    canDelete={selected !== undefined}
    deleteMessage={_('config_editor.delete_field_confirm', { values: { name: selectedName } })}
    onMove={(offset) => {
      selectedIndex = moveListItemBy(items, selectedIndex, offset);
    }}
    onDelete={() => {
      items.splice(selectedIndex, 1);
      selectedIndex = -1;

      if (!items.length) {
        onChange(undefined);
      }
    }}
  >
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
  </ListToolbar>
  {#if items.length}
    <Listbox ariaLabel={label}>
      <!-- Keyed by position, as an invalid list can have a name twice -->
      {#each items as item, index (index)}
        <Option
          label={getItemName(item)}
          selected={index === selectedIndex}
          onSelect={() => {
            selectedIndex = index;
          }}
          {...drag.itemProps(items, index)}
        />
      {/each}
    </Listbox>
  {/if}
  {#if selected !== undefined && isFieldItem(selected)}
    <p>{_('config_editor.edit_in_field_list')}</p>
  {:else if selected !== undefined}
    {#key selectedIndex}
      <div role="none" class="choice">
        <code id="{formId}-label">{selectedName}</code>
        <ChoiceInput
          labelId="{formId}-label"
          value={isObject(selected) ? selected : undefined}
          custom
          onChange={(newValue) => {
            items[selectedIndex] = customizeItem(selected, !!newValue);
          }}
        />
      </div>
      {#if isObject(selected)}
        {@render options(selected)}
      {/if}
    {/key}
  {/if}
</div>

<style>
  .wrapper {
    display: flex;
    flex: auto;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .choice {
    display: flex;
    align-items: center;
    gap: 8px;
  }
</style>
