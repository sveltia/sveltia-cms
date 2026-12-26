<!--
  @component
  Controls of a paginated list, shown below it: the range of the items on the current page, buttons
  for the previous and next pages, and menus to pick a page and the number of items on a page. It’s
  hidden while everything fits on a page of the smallest size. On a small screen, only the range and
  the buttons are shown.
-->
<script>
  import { _, isRTL } from '@sveltia/i18n';
  import { Button, Icon, Option, Select, Spacer } from '@sveltia/ui';
  import { tick, untrack } from 'svelte';

  import { announcedPageStatus } from '$lib/services/app/navigation';
  import { NEXT_PAGE_SHORTCUT, PREVIOUS_PAGE_SHORTCUT } from '$lib/services/app/shortcuts';
  import { getPagePickerItems } from '$lib/services/common/pagination';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @typedef {object} Props
   * @property {number} page Current page, starting from 1.
   * @property {number} pageCount Number of pages.
   * @property {number} first Position of the first item on the page, starting from 1.
   * @property {number} last Position of the last item on the page.
   * @property {number} total Number of items.
   * @property {number} pageSize Number of items on a page.
   * @property {number[]} pageSizes Page sizes offered, in ascending order.
   * @property {(page: number) => void} onPageChange Go to a page.
   * @property {(size: number) => void} onPageSizeChange Change the number of items on a page.
   * @property {string} [aria-controls] ID of the list the controls page through.
   */

  /** @type {Props} */
  let {
    page,
    pageCount,
    first,
    last,
    total,
    pageSize,
    pageSizes,
    onPageChange,
    onPageSizeChange,
    'aria-controls': ariaControls = undefined,
  } = $props();

  /** @type {HTMLElement | undefined} */
  let nav;
  /** @type {HTMLButtonElement | undefined} */
  let previousButton = $state.raw();
  /** @type {HTMLButtonElement | undefined} */
  let nextButton = $state.raw();

  const visible = $derived(total > pageSizes[0]);
  const atStart = $derived(page <= 1);
  const atEnd = $derived(page >= pageCount);

  // A disabled button loses the focus, so move it to the other button. This runs before the DOM is
  // updated, while the button being disabled still has the focus
  $effect.pre(() => {
    const isStart = atStart;
    const isEnd = atEnd;

    untrack(() => {
      const { activeElement } = document;

      if (isEnd && activeElement === nextButton) {
        tick().then(() => (isStart ? nav : previousButton)?.focus());
      } else if (isStart && activeElement === previousButton) {
        tick().then(() => (isEnd ? nav : nextButton)?.focus());
      }
    });
  });

  /**
   * Tell screen reader users which page is shown.
   */
  const announce = () => {
    announcedPageStatus.current = _('page_x_of_y', { values: { page, count: pageCount } });
  };

  /**
   * Go to a page, unless it’s the current one.
   * @param {number} number Page number.
   */
  const goTo = async (number) => {
    // The menu also reports its value when it’s shown
    if (number === page) {
      return;
    }

    onPageChange(number);
    await tick();
    announce();
  };

  /**
   * Change the page size, unless it’s the current one.
   * @param {number} size Page size.
   */
  const changeSize = async (size) => {
    if (size === pageSize) {
      return;
    }

    onPageSizeChange(size);
    await tick();
    announce();
  };
</script>

{#if visible}
  <nav
    class="pagination-bar"
    aria-label={_('pagination')}
    tabindex="-1"
    {@attach (element) => {
      nav = element;
    }}
  >
    <span class="range">{_('page_range', { values: { first, last, total } })}</span>
    {#if !env.isSmallScreen}
      <!-- The buttons stay next to the range on a small screen, where the floating button to create
      an entry covers the end of the bar -->
      <Spacer flex />
      <Select
        variant="ghost"
        size="small"
        ariaLabel={_('items_per_page')}
        value={pageSize}
        onChange={({ detail: { value } }) => {
          changeSize(Number(value));
        }}
      >
        {#each pageSizes as size (size)}
          <Option
            label={_('x_per_page', { values: { count: size } })}
            value={size}
            selected={size === pageSize}
          />
        {/each}
      </Select>
    {/if}
    <Button
      bind:element={previousButton}
      variant="ghost"
      size="small"
      iconic
      disabled={atStart}
      aria-label={_('previous_page')}
      keyShortcuts={PREVIOUS_PAGE_SHORTCUT}
      aria-controls={ariaControls}
      onclick={() => {
        goTo(page - 1);
      }}
    >
      {#snippet startIcon()}
        <Icon name={isRTL() ? 'chevron_right' : 'chevron_left'} />
      {/snippet}
    </Button>
    {#if !env.isSmallScreen}
      <Select
        variant="ghost"
        size="small"
        ariaLabel={_('page')}
        value={page}
        onChange={({ detail: { value } }) => {
          goTo(Number(value));
        }}
      >
        {#each getPagePickerItems(page, pageCount) as number (number)}
          <Option
            label={_('page_x', { values: { page: number } })}
            value={number}
            selected={number === page}
          />
        {/each}
      </Select>
    {/if}
    <Button
      bind:element={nextButton}
      variant="ghost"
      size="small"
      iconic
      disabled={atEnd}
      aria-label={_('next_page')}
      keyShortcuts={NEXT_PAGE_SHORTCUT}
      aria-controls={ariaControls}
      onclick={() => {
        goTo(page + 1);
      }}
    >
      {#snippet startIcon()}
        <Icon name={isRTL() ? 'chevron_left' : 'chevron_right'} />
      {/snippet}
    </Button>
  </nav>
{/if}

<style>
  .pagination-bar {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    border-block-start: 1px solid var(--sui-color-border-secondary);
    padding-block: 4px;
    padding-inline: 16px 4px;
  }

  .range {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
    white-space: nowrap;
  }
</style>
