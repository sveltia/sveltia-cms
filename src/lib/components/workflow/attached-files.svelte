<!--
  @component
  Lists of the assets, the changes to their details and the companion entries published along with
  an unpublished entry, shown in the dialogs to publish it or schedule it to be published, so a file
  or entry nobody expects there can be noticed. It renders nothing if there’s none.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import { getAttachedFiles } from '$lib/services/workflow/attached-files';
  import { getCompanionEntryItems } from '$lib/services/workflow/companion-entries';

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
  const companions = $derived(getCompanionEntryItems(entry.workflow.companions ?? []));
</script>

{#snippet list(
  /** @type {string} */ labelId,
  /** @type {string} */ heading,
  /** @type {{ title?: string, paths: string[], note: string }[]} */ items,
)}
  <div role="none" class="attached-files">
    <p id={labelId}>{heading}</p>
    <!-- The list can scroll, so it has to be reachable with the keyboard -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <ul aria-labelledby={labelId} tabindex="0">
      <!-- Entries can share a file and a title, so there’s only the position to tell them apart -->
      {#each items as { title, paths, note }, index (index)}
        <li>
          <bdi>{title ?? paths[0]}</bdi>
          <span class="note">{note}</span>
          {#if title !== undefined}
            {#each paths as path (path)}
              <div role="none" class="path"><bdi>{path}</bdi></div>
            {/each}
          {/if}
        </li>
      {/each}
    </ul>
  </div>
{/snippet}

{#if files.length}
  {@render list(
    `${id}-files`,
    _('workflow.files_published_along'),
    files.map(({ path, replaced, details }) => ({
      paths: [path],
      note: _(
        details
          ? `workflow.file_details_${details}`
          : replaced
            ? 'workflow.file_replaced'
            : 'workflow.file_new',
      ),
    })),
  )}
{/if}
{#if companions.length}
  {@render list(
    `${id}-entries`,
    _('workflow.entries_published_along'),
    companions.map(({ label, paths, publishedEntry }) => ({
      title: label,
      paths,
      note: _(publishedEntry ? 'workflow.entry_changed' : 'workflow.entry_new'),
    })),
  )}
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

  .path {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .note {
    margin-inline-start: 4px;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
