<script>
  import { _ } from '@sveltia/i18n';
  import { EmptyState, GridBody, InfiniteScroll } from '@sveltia/ui';
  import { sleep } from '@sveltia/utils/misc';
  import { untrack } from 'svelte';

  import ListContainer from '$lib/components/common/list-container.svelte';
  import ListingGrid from '$lib/components/common/listing-grid.svelte';
  import PaginationBar from '$lib/components/common/pagination-bar.svelte';
  import EntryBulkEditList from '$lib/components/contents/list/entry-bulk-edit-list.svelte';
  import EntryListItem from '$lib/components/contents/list/entry-list-item.svelte';
  import EntryReorderList from '$lib/components/contents/list/entry-reorder-list.svelte';
  import EntryTableHead from '$lib/components/contents/list/entry-table-head.svelte';
  import LocalDraftList from '$lib/components/contents/list/local-draft-list.svelte';
  import CreateEntryButton from '$lib/components/contents/toolbar/create-entry-button.svelte';
  import { getGroupLabel, isCollapsedByDefault, isGroupCollapsed } from '$lib/services/common/view';
  import { selectedCollection } from '$lib/services/contents/collection';
  import {
    bulkEditing,
    entryGroups,
    listedEntries,
    listedUnpublishedEntries,
    reordering,
  } from '$lib/services/contents/collection/view';
  import { viewGroups } from '$lib/services/contents/collection/view/group';
  import { listCollection } from '$lib/services/contents/collection/view/list-collection';
  import {
    listableGroups,
    pageLayout,
    pageSize,
    pageSizes,
    setGroupExpanded,
    setPage,
    setPageSize,
  } from '$lib/services/contents/collection/view/pagination';
  import {
    currentView,
    getEntryOrderKey,
    getEntryViewType,
    getEntryViewTypes,
  } from '$lib/services/contents/collection/view/settings';
  import { sortKeys } from '$lib/services/contents/collection/view/sort-keys';
  import { getTableColumns } from '$lib/services/contents/collection/view/table';
  import { getLocalDrafts, watchStoredBackups } from '$lib/services/contents/draft/local-drafts';
  import { retainDeployPolling } from '$lib/services/deployments/poll';
  import { env } from '$lib/services/user/env.svelte';
  import { isContributorRestricted } from '$lib/services/workflow/write-access';

  /**
   * @import { Entry, EntryTableColumn, InternalEntryCollection } from '$lib/types/private';
   */

  const collection = $derived(
    /** @type {InternalEntryCollection | undefined} */ (selectedCollection.current),
  );
  // The collection with the list options of the folder being browsed. It’s only undefined when
  // `collection` is, in which case none of the parts below that read it are rendered
  const viewCollection = $derived(/** @type {InternalEntryCollection} */ (listCollection.current));
  const viewType = $derived(
    getEntryViewType({
      type: currentView.current.type,
      types: getEntryViewTypes(viewCollection),
      isLargeScreen: env.isLargeScreen,
      reordering: reordering.current,
    }),
  );
  /** @type {EntryTableColumn[]} */
  const columns = $derived(
    viewType === 'table' && viewCollection
      ? getTableColumns({
          collection: viewCollection,
          sortKeys: sortKeys.current.map(({ key }) => key),
        })
      : [],
  );
  const collapsedByDefault = $derived(
    isCollapsedByDefault(viewGroups.current, currentView.current.group),
  );
  const hasEntries = $derived(entryGroups.current.some(({ entries }) => entries.length));
  // Changes when the entries are sorted, filtered or grouped differently, which starts the list
  // again from the top: the rows are rendered anew a chunk at a time, rather than every row loaded
  // so far being rendered at once in the new order, and the list is scrolled back to the top
  const orderKey = $derived(getEntryOrderKey(currentView.current));
  // The current page, if the list is paginated
  const layout = $derived(pageLayout.current);
  const shownGroups = $derived(layout ? layout.groups : listableGroups.current);
  // The drafts and the unpublished entries are pinned to the top of the first page
  const showsPinned = $derived(!layout || layout.page === 1);
  // Likewise, the rows of another page are rendered anew, from the top
  const renderKey = $derived(
    layout ? `${orderKey}\n${layout.page}\n${pageSize.current}` : orderKey,
  );

  /**
   * Get a promise that defers rendering the rows of a group by a tick, so the toolbar stays
   * responsive while the groups are rendered anew, e.g. after a sort. The table view renders them
   * right away instead: waiting would leave the table with its header alone for a moment, and its
   * columns, sized to fit the cells, would collapse and spring back. The view type is read without
   * being tracked, so switching views later doesn’t render the groups anew and lose the rows loaded
   * so far.
   * @returns {Promise<void> | undefined} Promise, or `undefined` to render right away.
   */
  const deferRows = () => (untrack(() => viewType) === 'table' ? undefined : sleep());

  /**
   * Name of the group to focus once it’s rendered anew. A plain variable, as nothing reacts to it.
   * @type {string | undefined}
   */
  let groupToFocus;

  /**
   * Give the focus back to the header of a group that has just been collapsed or expanded, if that
   * took the user to another page, whose rows are rendered anew.
   * @param {HTMLElement} element Row group.
   * @param {string} name Group name.
   */
  const restoreGroupFocus = (element, name) => {
    if (groupToFocus === name) {
      groupToFocus = undefined;
      /** @type {HTMLElement | null} */ (element.querySelector('.expander'))?.focus();
    }
  };

  // Drafts that only exist in this browser. They aren’t sorted, filtered or grouped with the other
  // entries, nor can they be reordered or bulk edited, as they aren’t in the repository yet
  const localDrafts = $derived(
    collection && !reordering.current && !bulkEditing.current ? getLocalDrafts(collection) : [],
  );
  // The rows that come before the entries: the header of the table view, and the drafts
  const rowOffset = $derived((viewType === 'table' ? 1 : 0) + localDrafts.length);

  $effect(watchStoredBackups);

  // Unpublished entries are listed with a link to their deploy preview, except while the list is
  // being reordered or bulk edited
  const showsPreviewLinks = $derived(
    !!listedUnpublishedEntries.current.length && !reordering.current && !bulkEditing.current,
  );

  // Keep the deploy state of the unpublished entries up to date while their links are shown, so
  // they turn from a spinner into a link once the build finishes. One hold covers every row; the
  // release function is returned synchronously, or the hold would leak
  $effect(() => (showsPreviewLinks ? retainDeployPolling() : undefined));
</script>

{#snippet group(
  /** @type {InternalEntryCollection} */ _collection,
  /** @type {string} */ name,
  /** @type {Entry[]} */ entries,
)}
  <GridBody
    label={name !== '*'
      ? getGroupLabel(name)
      : showsPinned && listedUnpublishedEntries.current.length
        ? _('workflow.published_entries')
        : showsPinned && localDrafts.length
          ? _('local_draft.saved_entries')
          : undefined}
    collapsible={name !== '*'}
    expanded={!isGroupCollapsed(currentView.current, name, collapsedByDefault)}
    {@attach (/** @type {HTMLElement} */ element) => {
      restoreGroupFocus(element, name);
    }}
    onChange={({ detail: { expanded } }) => {
      if (setGroupExpanded(name, expanded)) {
        groupToFocus = name;
      }
    }}
  >
    <InfiniteScroll items={entries} itemKey="id">
      {#snippet renderItem(/** @type {Entry} */ entry)}
        <EntryListItem collection={_collection} {entry} {viewType} {columns} {rowOffset} />
      {/snippet}
    </InfiniteScroll>
  </GridBody>
{/snippet}

<!--
  The toolbar controls refer to this container by ID rather than the grid, which isn’t rendered when
  there is nothing to list, e.g. because of a filter
-->
<ListContainer id="entry-list" aria-label={_('entry_list')}>
  {#if collection}
    {#if bulkEditing.current}
      <EntryBulkEditList {collection} />
    {:else if hasEntries || listedUnpublishedEntries.current.length || localDrafts.length}
      <ListingGrid
        {viewType}
        aria-label={_('entries')}
        scrollKey={renderKey}
        aria-rowcount={listedEntries.current.length +
          listedUnpublishedEntries.current.length +
          rowOffset}
      >
        {#if reordering.current}
          <EntryReorderList {collection} {viewType} />
        {:else}
          {#if viewType === 'table'}
            <!-- The table view is only shown on a large screen, where the rows have checkboxes -->
            <EntryTableHead
              collection={viewCollection}
              {columns}
              showCheckbox={!isContributorRestricted()}
            />
          {/if}
          {#if showsPinned && localDrafts.length}
            <LocalDraftList
              {collection}
              drafts={localDrafts}
              {viewType}
              {columns}
              showCheckbox={!isContributorRestricted()}
            />
          {/if}
          {#if showsPinned && listedUnpublishedEntries.current.length}
            <GridBody label={_('workflow.unpublished_entries')}>
              {#each listedUnpublishedEntries.current as entry (entry.id)}
                <EntryListItem {collection} {entry} {viewType} {columns} {rowOffset} />
              {/each}
            </GridBody>
          {/if}
          {#key renderKey}
            {#each shownGroups as { name, entries } (name)}
              {#await deferRows() then}
                {@render group(collection, name, entries)}
              {/await}
            {/each}
          {/key}
          {#if localDrafts.length && !hasEntries && listedEntries.current.length}
            <!-- The drafts aren’t filtered, so say that the filter has left no other entry -->
            <GridBody label={_('no_entries_found')} />
          {/if}
        {/if}
      </ListingGrid>
    {:else if listedEntries.current.length}
      <EmptyState>
        <span role="none">{_('no_entries_found')}</span>
      </EmptyState>
    {:else}
      <EmptyState>
        <span role="none">{_('no_entries_created')}</span>
        <CreateEntryButton collectionName={collection.name} label={_('create_new_entry')} />
      </EmptyState>
    {/if}
  {:else}
    <EmptyState>
      <span role="none">{_('collection_not_found')}</span>
    </EmptyState>
  {/if}
</ListContainer>

{#if collection && layout}
  <PaginationBar
    page={layout.page}
    pageCount={layout.pageCount}
    first={layout.first}
    last={layout.last}
    total={layout.total}
    pageSize={pageSize.current}
    pageSizes={pageSizes.current}
    onPageChange={setPage}
    onPageSizeChange={setPageSize}
    aria-controls="entry-list"
  />
{/if}
