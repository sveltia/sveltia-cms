<script>
  import { _ } from '@sveltia/i18n';
  import { Checkbox } from '@sveltia/ui';

  import { togglePageSelection } from '$lib/services/common/pagination';

  /**
   * @import { Asset, Entry, ExternalAsset } from '$lib/types/private';
   */

  /**
   * @typedef {Entry | Asset | ExternalAsset} Item
   */

  /**
   * @typedef {object} Props
   * @property {Item[]} allItems All available items.
   * @property {{ current: Item[] }} selectedItems Selected items.
   * @property {Item[]} [pageItems] Items on the current page of a paginated list. The checkbox then
   * selects and deselects these alone, keeping the items selected on other pages.
   */

  /** @type {Props} */
  let { allItems, selectedItems, pageItems = undefined } = $props();

  /** @type {HTMLElement | undefined} */
  let wrapper;

  const totalCount = $derived(allItems.length);
  const selectedCount = $derived(selectedItems.current.length);
  const anySelected = $derived(!!selectedCount);
  // Number of the items the checkbox toggles, and how many of them are selected
  const toggledCount = $derived(pageItems ? pageItems.length : totalCount);
  const checkedCount = $derived.by(() => {
    if (!pageItems) {
      return selectedCount;
    }

    const selected = new Set(selectedItems.current);

    return pageItems.filter((item) => selected.has(item)).length;
  });
  const anyChecked = $derived(!!checkedCount);
  const allChecked = $derived(anyChecked && checkedCount === toggledCount);

  /**
   * Move focus to the checkbox.
   */
  export const focus = () => {
    /** @type {HTMLElement | null | undefined} */
    (wrapper?.querySelector('[role="checkbox"]'))?.focus();
  };
</script>

<div
  role="none"
  class="wrapper"
  {@attach (element) => {
    wrapper = element;
  }}
>
  <Checkbox
    disabled={!toggledCount}
    ariaLabel={_('select_all')}
    checked={anyChecked && !allChecked ? 'mixed' : anyChecked}
    onChange={() => {
      if (pageItems) {
        selectedItems.current = togglePageSelection(selectedItems.current, pageItems);
      } else {
        selectedItems.current = allChecked ? [] : [...allItems];
      }
    }}
  />
  {#if anySelected}
    <span role="none">
      {_('x_of_x_selected', { values: { total: totalCount, selected: selectedCount } })}
    </span>
  {/if}
</div>

<style>
  .wrapper {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-inline: 20px;
  }

  span {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
