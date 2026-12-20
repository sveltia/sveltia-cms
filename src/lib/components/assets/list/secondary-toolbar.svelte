<!--
  @component
  Secondary toolbar of the Asset Library, shared by repository folders and external locations: item
  selector, optional search box, sort/filter/group menus, view switcher and Info pane toggle. The
  view settings live in the shared `currentView`.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Divider, Icon, MenuItemCheckbox, SearchBar, Spacer, Toolbar } from '@sveltia/ui';

  import FilterMenu from '$lib/components/common/page-toolbar/filter-menu.svelte';
  import GroupMenu from '$lib/components/common/page-toolbar/group-menu.svelte';
  import ItemSelector from '$lib/components/common/page-toolbar/item-selector.svelte';
  import SortMenu from '$lib/components/common/page-toolbar/sort-menu.svelte';
  import ViewSwitcher from '$lib/components/common/page-toolbar/view-switcher.svelte';
  import { ASSET_KINDS } from '$lib/services/assets/kinds';
  import { currentView } from '$lib/services/assets/view/settings';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @import { Asset, ExternalAsset, SortKey } from '$lib/types/private';
   * @import { ViewGroup } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {(Asset | ExternalAsset)[]} allItems Listed items the item selector can select.
   * @property {{ current: (Asset | ExternalAsset)[] }} selectedItems Selected items.
   * @property {number} totalCount Number of assets in the location before any filter or search
   * narrows them down, so that the menus stay enabled and the filter can be reset.
   * @property {SortKey[]} sortKeys Sort keys shown in the Sort menu.
   * @property {ViewGroup[]} [groups] Grouping options shown in the Group menu. The menu is omitted
   * when there are none, as repository assets have nothing to group by.
   * @property {string[]} [groupNames] Names of the groups currently in the list, which the Group
   * menu’s Expand All and Collapse All items act on.
   * @property {{ current: string }} [searchTerms] Search terms to bind a search box to. The box is
   * omitted when this is not given, as repository assets are searched with the global search.
   * @property {boolean} [unusedFilter] Whether to offer the option to only show the assets no entry
   * uses. Only repository assets can be looked up in the entries.
   */

  /** @type {Props} */
  let {
    allItems,
    selectedItems,
    totalCount,
    sortKeys,
    groups = [],
    groupNames = [],
    searchTerms = undefined,
    unusedFilter = false,
  } = $props();

  const hasListedAssets = $derived(!!totalCount);
  const hasMultipleAssets = $derived(totalCount > 1);
  // A filter can hide every asset, so the menu stays enabled while one is applied, or it couldn’t
  // be reset once there’s only one asset left
  const isFiltered = $derived(!!currentView.current.filter || !!currentView.current.unused);
</script>

<Toolbar variant="secondary" ariaLabel={_('asset_list')}>
  {#if !(env.isSmallScreen || env.isMediumScreen)}
    <ItemSelector {allItems} {selectedItems} />
  {/if}
  <Spacer flex />
  {#if searchTerms}
    <SearchBar
      dir="auto"
      flex={env.isSmallScreen}
      bind:value={searchTerms.current}
      ariaLabel={_('assets_dialog.search_for_file')}
      aria-controls="asset-list"
    />
  {/if}
  <SortMenu disabled={!hasMultipleAssets} {currentView} {sortKeys} aria-controls="asset-list" />
  <FilterMenu
    label={_('type')}
    disabled={!hasMultipleAssets && !isFiltered}
    {currentView}
    noneLabel={_('all')}
    filters={ASSET_KINDS.map((type) => ({ label: _(type), field: 'fileType', pattern: type }))}
    aria-controls="asset-list"
  >
    {#if unusedFilter}
      <Divider />
      <MenuItemCheckbox
        label={_('not_used_in_entries')}
        checked={!!currentView.current.unused}
        onChange={() => {
          currentView.current = { ...currentView.current, unused: !currentView.current.unused };
        }}
      />
    {/if}
  </FilterMenu>
  {#if groups.length}
    <GroupMenu
      disabled={!hasMultipleAssets}
      {currentView}
      {groups}
      {groupNames}
      aria-controls="asset-list"
    />
  {/if}
  <ViewSwitcher disabled={!hasListedAssets} {currentView} aria-controls="asset-list" />
  {#if !(env.isSmallScreen || env.isMediumScreen)}
    {const label = $derived(_(currentView.current.showInfo ? 'hide_info' : 'show_info'))}
    <Divider orientation="vertical" />
    <Button
      variant="ghost"
      iconic
      disabled={!hasListedAssets}
      pressed={!!currentView.current.showInfo}
      tooltip={label}
      aria-label={label}
      aria-controls={currentView.current.showInfo ? 'asset-info' : undefined}
      aria-expanded={!!currentView.current.showInfo}
      onclick={() => {
        currentView.current = {
          ...currentView.current,
          showInfo: !currentView.current.showInfo,
        };
      }}
    >
      {#snippet startIcon()}
        <Icon name="info" />
      {/snippet}
    </Button>
  {/if}
</Toolbar>
