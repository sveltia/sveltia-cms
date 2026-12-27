<script>
  import { _ } from '@sveltia/i18n';
  import { Divider, Icon, OptionGroup, Tree, TreeItem } from '@sveltia/ui';
  import { sleep } from '@sveltia/utils/misc';

  import CollectionTreeItem from '$lib/components/contents/list/collection-tree-item.svelte';
  import SingletonTreeItem from '$lib/components/contents/list/singleton-tree-item.svelte';
  import NotificationsButton from '$lib/components/global/toolbar/items/notifications-button.svelte';
  import PublishButton from '$lib/components/global/toolbar/items/publish-button.svelte';
  import QuickSearchBar from '$lib/components/global/toolbar/items/quick-search-bar.svelte';
  import SiteStatus from '$lib/components/global/toolbar/items/site-status.svelte';
  import { appNumberFormatter } from '$lib/services/app/i18n';
  import { goto } from '$lib/services/app/navigation';
  import { cmsConfig } from '$lib/services/config';
  import { hasSingletonList, selectedCollection } from '$lib/services/contents/collection';
  import { isListedInContents } from '$lib/services/contents/collection/admin-singletons';
  import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
  import { hasNestedEntries } from '$lib/services/contents/collection/nested';
  import { isSingletonCollection } from '$lib/services/contents/collection/predicates';
  import { getSidebarSections } from '$lib/services/contents/collection/sidebar';
  import { getCollectionPath } from '$lib/services/contents/editor/route';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @typedef {object} Props
   * @property {boolean} [isSearchPage] Whether the current page is the search results page.
   */

  /** @type {Props} */
  let { isSearchPage = false } = $props();

  const sections = $derived(
    getSidebarSections({
      config: cmsConfig.current,
      // The singletons get an entry list of their own, like a file collection, only when there is
      // no visible collection to show instead; a small screen lists every collection and file
      singletonListShown: !env.isSmallScreen && hasSingletonList(),
      // Those with the `admin` option are on the Administration page
      isSingletonListed: isListedInContents,
    }),
  );
  const singletonListSelected = $derived(
    !!selectedCollection.current && isSingletonCollection(selectedCollection.current),
  );
  // Only a collection with nested entries has a folder tree, and with it a chevron in front of its
  // icon. Without one, nothing in the list can expand, so the space kept for the chevrons is
  // dropped.
  const hasAnyNestedEntries = $derived(
    sections.some(({ items }) =>
      items.some((item) => item.type === 'collection' && hasNestedEntries(item.collection)),
    ),
  );
</script>

<nav class="primary-sidebar app-frame" aria-label={_('contents')}>
  {#if env.isSmallScreen}
    <header>
      <h2>{_('contents')}</h2>
      <div role="none" class="header-actions">
        <PublishButton />
        <SiteStatus />
        <NotificationsButton />
      </div>
    </header>
    <QuickSearchBar
      onclick={(event) => {
        event.preventDefault();
        goto('/search');
      }}
    />
  {/if}
  <!-- The chevron is the only way to expand or collapse a folder, so that activating a collection
  or a folder always navigates to it -->
  <Tree
    class={hasAnyNestedEntries ? undefined : 'flat'}
    ariaLabel={_('collection_list')}
    aria-controls={isSearchPage || env.isSmallScreen ? undefined : 'collection-container'}
    expandOnSelect={false}
  >
    {#each sections as section (section.id)}
      <OptionGroup label={section.label}>
        {#each section.items as item (item.id)}
          {#if item.type === 'singleton-list'}
            <TreeItem
              label={_('files')}
              selected={singletonListSelected}
              onSelect={() => {
                goto(getCollectionPath(SINGLETONS_COLLECTION_NAME), { transitionType: 'forwards' });
              }}
            >
              {#snippet startIcon()}
                <Icon name="bookmark_manager" />
              {/snippet}
              {#snippet endIcon()}
                <span class="count" aria-label={_('x_entries', { values: { count: item.count } })}>
                  {appNumberFormatter.current.format(item.count)}
                </span>
              {/snippet}
            </TreeItem>
          {:else}
            {#await sleep() then}
              {#if item.type === 'collection'}
                <CollectionTreeItem collection={item.collection} {isSearchPage} />
              {:else if item.type === 'file'}
                <SingletonTreeItem file={item.file} />
              {:else if item.divider}
                <Divider />
              {/if}
            {/await}
          {/if}
        {/each}
      </OptionGroup>
    {/each}
  </Tree>
</nav>

<style>
  .header-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }
</style>
