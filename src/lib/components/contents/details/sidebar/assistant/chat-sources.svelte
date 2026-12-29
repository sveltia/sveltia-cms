<!--
  @component
  Web pages an answer of the AI Assistant is based on.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import { isHttpURL } from '$lib/services/utils/string';

  /**
   * @import { AssistantSource } from '$lib/services/contents/editor/assistant/sources';
   */

  /**
   * @typedef {object} Props
   * @property {AssistantSource[]} sources Sources.
   */

  /** @type {Props} */
  let { sources } = $props();

  const id = $props.id();

  // Chats come from storage, so the scheme is checked again
  const links = $derived(
    sources
      .filter((source) => isHttpURL(source?.url))
      .map(({ url, title }) => ({ url, label: title || new URL(url).hostname })),
  );
</script>

{#if links.length}
  <div role="none" class="sources">
    <h4 id="{id}-title">{_('entry_sidebar.assistant.web_search.sources')}</h4>
    <ul aria-labelledby="{id}-title">
      {#each links as { url, label } (url)}
        <li><a href={url} target="_blank" rel="noopener noreferrer">{label}</a></li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  .sources {
    font-size: var(--sui-font-size-sm);
  }

  h4 {
    margin: 0;
    color: var(--sui-color-text-secondary);
    font-size: inherit;
  }

  ul {
    margin: 0;
    padding-inline-start: 20px;
  }
</style>
