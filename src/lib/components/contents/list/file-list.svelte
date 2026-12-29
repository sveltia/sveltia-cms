<script>
  import { _ } from '@sveltia/i18n';
  import { EmptyState } from '@sveltia/ui';

  import ListContainer from '$lib/components/common/list-container.svelte';
  import FileGrid from '$lib/components/contents/list/file-grid.svelte';
  import { selectedCollection } from '$lib/services/contents/collection';
  import { isAdminSingleton } from '$lib/services/contents/collection/admin-singletons';
  import { isValidCollectionFile } from '$lib/services/contents/collection/predicates';

  /**
   * @import { InternalFileCollection } from '$lib/types/private';
   */

  // The list is only shown for a file collection
  const collection = $derived(
    /** @type {InternalFileCollection | undefined} */ (selectedCollection.current),
  );
  // Singletons with the `admin` option are listed on the Administration page instead
  const files = $derived(
    collection?.files
      .filter(isValidCollectionFile)
      .filter((file) => !isAdminSingleton(collection.name, file)) ?? [],
  );
</script>

<ListContainer aria-label={_('file_list')}>
  {#if files.length && collection}
    <FileGrid {collection} {files} />
  {:else}
    <EmptyState>
      <span role="none">{_('no_files_in_collection')}</span>
    </EmptyState>
  {/if}
</ListContainer>
