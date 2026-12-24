<!--
  @component
  Dialog to pick the values of a value filter with too many choices to list in the Filter menu. The
  list can be searched, and the picked values are applied with the OK button.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import {
    Button,
    Dialog,
    EmptyState,
    InfiniteScroll,
    Listbox,
    Option,
    SearchBar,
  } from '@sveltia/ui';

  import {
    getChoiceLabel,
    getSelectedChoices,
    isValueSelected,
    setValueFilter,
    toggleValueFilter,
  } from '$lib/services/contents/collection/view/value-filters';
  import { normalize } from '$lib/services/search/util';

  /**
   * @import { EntryListView, ValueFilterMenu, ValueFilterValue } from '$lib/types/private';
   */

  /**
   * @typedef {object} Item
   * @property {string} key Key that identifies the choice.
   * @property {ValueFilterValue} value Stored value.
   * @property {string} label Localized label.
   * @property {string} searchValue Normalized label.
   */

  /**
   * @typedef {object} Props
   * @property {{ current: EntryListView }} currentView Current view details.
   * @property {ValueFilterMenu[]} menus Value filters, each with its choices.
   * @property {() => void} [onClose] Called once the dialog is closed, however that is.
   */

  /** @type {Props} */
  const { currentView, menus, onClose } = $props();

  let isOpen = $state(false);
  /** @type {string | undefined} */
  let field = $state();
  let rawSearchTerms = $state('');
  /**
   * Values ticked in the dialog, kept in the shape of a view, apart from the current view until the
   * OK button is clicked.
   * @type {EntryListView}
   */
  let draft = $state.raw({});

  // Undefined once the field has no choices left
  const menu = $derived(menus.find((item) => item.field === field));

  /**
   * Open the dialog to pick from a value filter, starting with the values picked in the view.
   * @param {string} newField Field of the value filter.
   */
  export const open = (newField) => {
    field = newField;
    draft = { valueFilters: currentView.current.valueFilters };
    rawSearchTerms = '';
    isOpen = true;
  };

  $effect(() => {
    if (!menu) {
      isOpen = false;
    }
  });

  const items = $derived(
    (menu?.choices ?? []).map((choice) => {
      const label = getChoiceLabel(/** @type {ValueFilterMenu} */ (menu), choice);

      return {
        key: choice.key,
        value: choice.value,
        label,
        searchValue: normalize(label),
      };
    }),
  );
  const searchTerms = $derived(normalize(rawSearchTerms));
  // The list is filtered here rather than by the list box, which only knows the rendered options
  const matchingItems = $derived.by(() => {
    const terms = searchTerms.split(/\s+/);

    return items.filter(({ searchValue }) => terms.every((term) => searchValue.includes(term)));
  });
  const selectedCount = $derived(menu ? getSelectedChoices(draft, menu).length : 0);
</script>

<Dialog
  bind:open={isOpen}
  title={menu?.label ?? ''}
  onOk={() => {
    /* v8 ignore else -- the dialog is closed once there is no menu */
    if (menu) {
      // Leave out the values no entry has anymore, which the list doesn’t offer
      currentView.current = setValueFilter(
        currentView.current,
        menu.field,
        getSelectedChoices(draft, menu).map(({ value }) => value),
      );
    }
  }}
  {onClose}
>
  <SearchBar dir="auto" flex bind:value={rawSearchTerms} ariaLabel={_('search_values')} />
  <!-- A new list for each search, so it starts from the top -->
  {#key searchTerms}
    <div role="none" class="choices">
      {#if matchingItems.length}
        <Listbox multiple ariaLabel={menu?.label}>
          <InfiniteScroll items={matchingItems} itemKey="key" itemChunkSize={50}>
            {#snippet renderItem(/** @type {Item} */ { value, label })}
              <Option
                {label}
                selected={isValueSelected(draft, /** @type {string} */ (menu?.field), value)}
                onChange={() => {
                  draft = toggleValueFilter(draft, /** @type {string} */ (menu?.field), value);
                }}
              />
            {/snippet}
          </InfiniteScroll>
        </Listbox>
      {:else}
        <EmptyState>
          <span role="alert">{_('no_results')}</span>
        </EmptyState>
      {/if}
    </div>
  {/key}
  {#snippet footerExtra()}
    <Button
      variant="secondary"
      label={_('clear_all')}
      onclick={() => {
        draft = {};
      }}
    />
    <div role="status" class="count">
      {_('x_of_x_selected', {
        values: { selected: selectedCount, total: items.length },
      })}
    </div>
  {/snippet}
</Dialog>

<style>
  .choices {
    overflow: auto;
    margin-block-start: 8px;
    height: min(360px, 40dvh);
  }

  .count {
    font-size: var(--sui-font-size-sm);
  }
</style>
