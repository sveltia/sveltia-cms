<!--
  @component
  List of the assets published along with an unpublished entry, shown in the dialogs to publish it
  or schedule it to be published, so a file nobody expects there can be noticed. It renders nothing
  if there’s none.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import { getAttachedFiles } from '$lib/services/workflow/attached-files';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} entry Unpublished entry.
   */

  /** @type {Props} */
  let { entry } = $props();

  const id = $props.id();
  const files = $derived(getAttachedFiles(entry));
</script>

{#if files.length}
  <div role="none" class="attached-files">
    <p id="{id}-label">{_('workflow.files_published_along')}</p>
    <!-- The list can scroll, so it has to be reachable with the keyboard -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <ul aria-labelledby="{id}-label" tabindex="0">
      {#each files as { path, replaced } (path)}
        <li>
          <bdi>{path}</bdi>
          <span class="note">
            {_(replaced ? 'workflow.file_replaced' : 'workflow.file_new')}
          </span>
        </li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  .attached-files {
    margin-block-start: 12px;
  }

  p {
    margin: 0;
  }

  ul {
    overflow-y: auto;
    margin: 4px 0 0;
    padding-inline-start: 20px;
    max-height: 160px;
  }

  li {
    overflow-wrap: anywhere;
  }

  .note {
    margin-inline-start: 4px;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
