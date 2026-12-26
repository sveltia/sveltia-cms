<!--
  @component
  Implement the value filter items of the entry list’s Filter menu: a submenu per field, listing the
  values the entries have, or an item opening a dialog for a long list, followed by a button to
  clear all the filters.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Divider, MenuItem, MenuItemCheckbox } from '@sveltia/ui';

  import {
    clearFilters,
    getChoiceLabel,
    getSelectedChoices,
    isValueSelected,
    MAX_SUBMENU_CHOICES,
    toggleValueFilter,
  } from '$lib/services/contents/collection/view/value-filters';

  /**
   * @import { EntryListView, ValueFilterMenu } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {{ current: EntryListView }} currentView Current view details.
   * @property {ValueFilterMenu[]} menus Value filters, each with its choices.
   * @property {(field: string) => void} onOpenDialog Called with the field of a value filter with a
   * long list of choices, to open the dialog to pick from it.
   * @property {boolean} [hasFixedFilters] Whether fixed filters are listed above these items, which
   * are then separated by a divider.
   */

  /** @type {Props} */
  const { currentView, menus, onOpenDialog, hasFixedFilters = false } = $props();

  const isFiltered = $derived(
    !!currentView.current.filters?.length ||
      !!Object.keys(currentView.current.valueFilters ?? {}).length,
  );

  /**
   * Get the label of a value filter, followed by the number of picked values, if any, and by an
   * ellipsis if it opens a dialog.
   * @param {ValueFilterMenu} menu Value filter.
   * @returns {string} Label.
   */
  const getMenuLabel = (menu) => {
    const { label, choices } = menu;
    const { length: count } = getSelectedChoices(currentView.current, menu);
    const suffix = choices.length > MAX_SUBMENU_CHOICES ? '_dialog' : '';

    if (count) {
      return _(`filter_label_with_count${suffix}`, { values: { label, count } });
    }

    return suffix ? _('filter_label_dialog', { values: { label } }) : label;
  };
</script>

{#if hasFixedFilters}
  <Divider />
{/if}
{#each menus as menu (menu.field)}
  {#if menu.choices.length > MAX_SUBMENU_CHOICES}
    <MenuItem
      label={getMenuLabel(menu)}
      onclick={() => {
        onOpenDialog(menu.field);
      }}
    />
  {:else}
    <MenuItem label={getMenuLabel(menu)}>
      {#snippet items()}
        {#each menu.choices as choice (choice.key)}
          <MenuItemCheckbox
            label={getChoiceLabel(menu, choice)}
            checked={isValueSelected(currentView.current, menu.field, choice.value)}
            onChange={() => {
              const { field } = menu;

              currentView.current = toggleValueFilter(currentView.current, field, choice.value);
            }}
          />
        {/each}
      {/snippet}
    </MenuItem>
  {/if}
{/each}
<Divider />
<MenuItem
  label={_('clear_filters')}
  disabled={!isFiltered}
  onclick={() => {
    currentView.current = clearFilters(currentView.current);
  }}
/>
