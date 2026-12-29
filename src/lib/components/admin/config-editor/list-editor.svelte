<!--
  @component
  A list of items in an input of the configuration editor: a toolbar to add, move and delete
  items, and a listbox to select one, which can be dragged to reorder. The input shows the
  options of the selected item below.
-->
<script>
  import { Listbox, Option } from '@sveltia/ui';

  import ListToolbar from '$lib/components/admin/config-editor/list-toolbar.svelte';
  import { createListDrag } from '$lib/services/config/editor/drag.svelte';
  import {
    getIndexAfterMove,
    moveListItemBy,
    moveListItemTo,
  } from '$lib/services/config/editor/list';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} label Name of the option.
   * @property {any[]} items Items, a deep state, or an empty array if the option is left out.
   * @property {number} selectedIndex Index of the selected item, or `-1` for none.
   * @property {(item: any) => string} getName Function getting the name an item is listed under.
   * @property {string} deleteMessage Question asked before the selected item is deleted.
   * @property {() => void} onEmpty Function called once the last item is deleted, to leave the
   * option out.
   * @property {Snippet} addControl Control adding an item.
   * @property {Snippet} [children] Options of the selected item.
   */

  /** @type {Props} */
  let {
    label,
    items,
    selectedIndex = $bindable(),
    getName,
    deleteMessage,
    onEmpty,
    addControl,
    children,
  } = $props();

  const hasSelection = $derived(items[selectedIndex] !== undefined);

  // Items can be dragged within the list
  const drag = createListDrag({
    // eslint-disable-next-line jsdoc/require-jsdoc
    onMove: (list, from, to) => {
      moveListItemTo(list, from, to);
      selectedIndex = getIndexAfterMove(selectedIndex, from, to);
    },
  });
</script>

<div role="group" class="wrapper" aria-label={label}>
  <ListToolbar
    ariaLabel={label}
    index={hasSelection ? selectedIndex : -1}
    length={items.length}
    canDelete={hasSelection}
    {deleteMessage}
    onMove={(offset) => {
      selectedIndex = moveListItemBy(items, selectedIndex, offset);
    }}
    onDelete={() => {
      items.splice(selectedIndex, 1);
      selectedIndex = -1;

      if (!items.length) {
        onEmpty();
      }
    }}
  >
    {@render addControl()}
  </ListToolbar>
  {#if items.length}
    <Listbox ariaLabel={label}>
      <!-- Keyed by position, as a list can have the same item twice -->
      {#each items as item, index (index)}
        <Option
          label={getName(item)}
          selected={index === selectedIndex}
          onSelect={() => {
            selectedIndex = index;
          }}
          {...drag.itemProps(items, index)}
        />
      {/each}
    </Listbox>
  {/if}
  {@render children?.()}
</div>

<style>
  .wrapper {
    display: flex;
    flex: auto;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
</style>
