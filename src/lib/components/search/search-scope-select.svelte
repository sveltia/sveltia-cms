<!--
  @component
  Dropdown limiting the search to a collection or an asset folder. It’s hidden when there’s only
  one thing to search.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Option, Select } from '@sveltia/ui';

  import { searchMode } from '$lib/services/search';
  import { selectSearchScope } from '$lib/services/search/input';
  import { searchScopeOptions, selectedSearchScopeOption } from '$lib/services/search/scope';

  const options = $derived(searchScopeOptions.current);
  /* v8 ignore start -- there’s only no option to find where the dropdown is hidden */
  const selectedKey = $derived(selectedSearchScopeOption.current?.key);
  /* v8 ignore stop */
</script>

{#if options.length > 1}
  {#key `${appLocale.current}-${searchMode.current}`}
    <Select
      ariaLabel={_('search_in')}
      value={selectedKey}
      onChange={(event) => {
        const option = options.find(({ key }) => key === event.detail.value);

        // The dropdown also reports the option it starts with, which mustn’t rewrite the URL
        // before the page has read it
        if (option && option.key !== selectedKey) {
          selectSearchScope(option.scope);
        }
      }}
    >
      {#each options as { key, label } (key)}
        <Option value={key} {label} selected={key === selectedKey} />
      {/each}
    </Select>
  {/key}
{/if}
