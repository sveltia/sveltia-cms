<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Divider, Icon, Spacer, Toolbar } from '@sveltia/ui';

  import FilterMenu from '$lib/components/common/page-toolbar/filter-menu.svelte';
  import GroupMenu from '$lib/components/common/page-toolbar/group-menu.svelte';
  import ItemSelector from '$lib/components/common/page-toolbar/item-selector.svelte';
  import SortMenu from '$lib/components/common/page-toolbar/sort-menu.svelte';
  import ViewSwitcher from '$lib/components/common/page-toolbar/view-switcher.svelte';
  import SelectionBanner from '$lib/components/contents/list/selection-banner.svelte';
  import ValueFilterDialog from '$lib/components/contents/list/value-filter-dialog.svelte';
  import ValueFilterMenuItems from '$lib/components/contents/list/value-filter-menu-items.svelte';
  import { getAssetFolder } from '$lib/services/assets/folders';
  import { selectedCollection } from '$lib/services/contents/collection';
  import { selectedEntries } from '$lib/services/contents/collection/entries';
  import {
    bulkEditing,
    entryGroups,
    listedEntryCount,
    reordering,
    valueFilterMenus,
  } from '$lib/services/contents/collection/view';
  import { viewFilters } from '$lib/services/contents/collection/view/filter';
  import { viewGroups } from '$lib/services/contents/collection/view/group';
  import { listCollection } from '$lib/services/contents/collection/view/list-collection';
  import {
    allSelectableEntries,
    pageEntries,
    paginating,
    selectionBannerState,
  } from '$lib/services/contents/collection/view/pagination';
  import { currentView, getEntryViewTypes } from '$lib/services/contents/collection/view/settings';
  import { sortKeys } from '$lib/services/contents/collection/view/sort-keys';
  import { env } from '$lib/services/user/env.svelte';
  import { isContributorRestricted } from '$lib/services/workflow/write-access';

  /**
   * @import { InternalEntryCollection } from '$lib/types/private';
   */

  const entryCollection = $derived(
    selectedCollection.current?._type === 'entry'
      ? /** @type {InternalEntryCollection} */ (selectedCollection.current)
      : undefined,
  );
  const collectionName = $derived(entryCollection?.name);
  // The count includes the entries hidden by a filter, so the menus stay enabled to reset it
  const hasListedEntries = $derived(!!listedEntryCount.current);
  const hasMultipleEntries = $derived(listedEntryCount.current > 1);

  const canSelect = $derived(
    !(env.isSmallScreen || env.isMediumScreen) && !isContributorRestricted(),
  );

  // Without any row on the page, e.g. while every group is collapsed, the checkbox works on the
  // whole list instead, as in a list that isn’t paginated
  const pageItems = $derived(
    paginating.current && pageEntries.current.length ? pageEntries.current : undefined,
  );

  /** @type {ItemSelector | undefined} */
  let itemSelector = $state();
  /** @type {FilterMenu | undefined} */
  let filterMenu = $state();
  /** @type {ValueFilterDialog | undefined} */
  let valueFilterDialog = $state();
</script>

{#if entryCollection && !reordering.current && !bulkEditing.current}
  <Toolbar variant="secondary" ariaLabel={_('entry_list')}>
    {#if canSelect}
      <ItemSelector
        bind:this={itemSelector}
        allItems={allSelectableEntries.current}
        {pageItems}
        selectedItems={selectedEntries}
      />
    {/if}
    <Spacer flex />
    <SortMenu
      disabled={!hasMultipleEntries || !sortKeys.current.length}
      {currentView}
      sortKeys={sortKeys.current}
      {collectionName}
      aria-controls="entry-list"
    />
    {#if viewFilters.current?.length || valueFilterMenus.current.length}
      <FilterMenu
        bind:this={filterMenu}
        disabled={!hasMultipleEntries}
        {currentView}
        filters={viewFilters.current}
        multiple={true}
        aria-controls="entry-list"
      >
        {#if valueFilterMenus.current.length}
          <ValueFilterMenuItems
            {currentView}
            menus={valueFilterMenus.current}
            onOpenDialog={(field) => {
              valueFilterDialog?.open(field);
            }}
            hasFixedFilters={!!viewFilters.current?.length}
          />
        {/if}
      </FilterMenu>
    {/if}
    {#if viewGroups.current?.length}
      <GroupMenu
        disabled={!hasMultipleEntries}
        {currentView}
        groups={viewGroups.current}
        groupNames={entryGroups.current.map(({ name }) => name)}
        aria-controls="entry-list"
      />
    {/if}
    <ViewSwitcher
      disabled={!hasListedEntries}
      {currentView}
      types={getEntryViewTypes(/** @type {InternalEntryCollection} */ (listCollection.current))}
      aria-controls="entry-list"
    />
    {#if !(env.isSmallScreen || env.isMediumScreen)}
      {const label = $derived(_(currentView.current.showMedia ? 'hide_assets' : 'show_assets'))}
      <Divider orientation="vertical" />
      <Button
        variant="ghost"
        iconic
        disabled={!hasListedEntries || !getAssetFolder({ collectionName })}
        pressed={!!currentView.current.showMedia}
        tooltip={label}
        aria-label={label}
        aria-controls={currentView.current.showMedia ? 'collection-assets' : undefined}
        aria-expanded={!!currentView.current.showMedia}
        onclick={() => {
          currentView.current = {
            ...currentView.current,
            showMedia: !currentView.current.showMedia,
          };
        }}
      >
        {#snippet startIcon()}
          <Icon name="photo_library" />
        {/snippet}
      </Button>
    {/if}
  </Toolbar>
  {#if canSelect && paginating.current}
    <SelectionBanner
      status={selectionBannerState.current}
      onSelectAll={() => {
        selectedEntries.current = [...allSelectableEntries.current];
      }}
      onClear={() => {
        selectedEntries.current = [];
      }}
      onFocusLost={() => {
        itemSelector?.focus();
      }}
    />
  {/if}
{/if}

<!-- Out of the menu, whose content is removed once it closes. An open dialog is dropped along with
its collection -->
{#key collectionName}
  <ValueFilterDialog
    bind:this={valueFilterDialog}
    {currentView}
    menus={valueFilterMenus.current}
    onClose={() => {
      // The menu item that opened the dialog is gone
      filterMenu?.focus();
    }}
  />
{/key}
