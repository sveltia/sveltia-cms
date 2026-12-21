<!--
  @component
  List of search results, shared by entries and assets: a grid of the matching items, or an empty
  state when nothing matches the search terms.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, EmptyState, Group, InfiniteScroll } from '@sveltia/ui';

  import ListingGrid from '$lib/components/common/listing-grid.svelte';
  import { announcedPageStatus } from '$lib/services/app/navigation';
  import { searchTerms } from '$lib/services/search';
  import { selectSearchScope } from '$lib/services/search/input';
  import { ALL_SCOPE_KEY, selectedSearchScopeOption } from '$lib/services/search/scope';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {any[]} items Matching items.
   * @property {string} itemKey Property of an item that identifies it in the list.
   * @property {string} label Name of the result type, used as the accessible name of the group
   * and the grid.
   * @property {string} emptyMessage Message shown when nothing matches the search terms.
   * @property {string} statusMessageKey Key of the message announced to screen readers, given the
   * search terms and the result count.
   * @property {Snippet<[any]>} renderItem Renders a listed item.
   * @property {string} searchAllLabel Label of the button that searches everything, shown when
   * nothing matches in the collection or folder the search is limited to.
   */

  /** @type {Props} */
  let { items, itemKey, label, emptyMessage, statusMessageKey, renderItem, searchAllLabel } =
    $props();

  const scopeKey = $derived(selectedSearchScopeOption.current?.key);
  const scoped = $derived(!!scopeKey && scopeKey !== ALL_SCOPE_KEY);
  /** Name of the collection or folder the search is limited to, if any. */
  const targetLabel = $derived(scoped ? selectedSearchScopeOption.current?.label : '');

  $effect(() => {
    const status = _(statusMessageKey, {
      values: {
        terms: searchTerms.current,
        count: items.length,
      },
    });

    // Also tells the difference after switching the target when the count stays the same
    announcedPageStatus.current = targetLabel
      ? `${status} ${_('searching_in_x', { values: { target: targetLabel } })}`
      : status;
  });
</script>

<Group ariaLabel={label}>
  <div role="none">
    {#if items.length}
      <ListingGrid viewType="list" aria-label={label} aria-rowcount={items.length}>
        {#key `${scopeKey}\n${searchTerms.current}`}
          <InfiniteScroll {items} {itemKey} {renderItem} />
        {/key}
      </ListingGrid>
    {:else if searchTerms.current}
      <EmptyState>
        <span role="none">{emptyMessage}</span>
        {#if scoped}
          <Button
            variant="secondary"
            label={searchAllLabel}
            onclick={() => {
              selectSearchScope({});
            }}
          />
        {/if}
      </EmptyState>
    {/if}
  </div>
</Group>
