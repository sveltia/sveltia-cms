<script>
  import { _ } from '@sveltia/i18n';
  import { onMount } from 'svelte';

  import PageContainer from '$lib/components/common/page-container.svelte';
  import SearchMainArea from '$lib/components/search/search-main-area.svelte';
  import { parseLocation } from '$lib/services/app/navigation';
  import { searchMode, searchTerms } from '$lib/services/search';
  import { isSearchRoute } from '$lib/services/search/navigation';

  /**
   * Navigate to the search page given the URL hash.
   */
  const navigate = () => {
    const { path, params } = parseLocation();

    // Without any terms, as on a small screen before they’re typed, only the mode is needed
    if (!isSearchRoute(path, params)) {
      searchMode.current ??= 'contents';
    }
  };

  onMount(() => {
    navigate();

    /** @type {HTMLInputElement} */ (document.querySelector('.sui.search-bar input'))?.focus();
  });
</script>

<svelte:window
  onhashchange={() => {
    navigate();
  }}
/>

<PageContainer aria-label={_('search_results_for_x', { values: { terms: searchTerms.current } })}>
  {#snippet main()}
    <SearchMainArea />
  {/snippet}
</PageContainer>
