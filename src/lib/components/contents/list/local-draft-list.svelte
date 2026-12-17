<!--
  @component
  Rows at the top of the entry list for the drafts that only exist in this browser: new entries and
  edits to existing entries that haven’t been saved to the repository yet. Clicking a row opens the
  draft in the editor, where it can be saved.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import {
    Button,
    ConfirmationDialog,
    GridBody,
    GridCell,
    GridRow,
    Icon,
    TruncatedText,
  } from '@sveltia/ui';

  import LocalDraftBadge from '$lib/components/contents/list/local-draft-badge.svelte';
  import StatusCell from '$lib/components/contents/list/status-cell.svelte';
  import { SUMMARY_COLUMN_KEY } from '$lib/services/contents/collection/view/table-keys';
  import { discardLocalDraft, openLocalDraft } from '$lib/services/contents/draft/local-drafts';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @import { LocalDraft } from '$lib/services/contents/draft/local-drafts';
   * @import { EntryTableColumn, InternalEntryCollection, ViewType } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {InternalEntryCollection} collection Selected collection.
   * @property {LocalDraft[]} drafts Drafts.
   * @property {ViewType} viewType View type.
   * @property {EntryTableColumn[]} columns Columns of the table view.
   * @property {boolean} showCheckbox Whether the other rows have a checkbox on a large screen. A
   * draft can’t be selected, so its cell is empty.
   */

  /** @type {Props} */
  let { collection, drafts, viewType, columns, showCheckbox } = $props();

  let showDiscardDialog = $state(false);
  /** @type {LocalDraft | undefined} */
  let discardingDraft = $state.raw();

  // The columns can be fields alone, without the summary, but a draft needs something to tell it by
  const titleColumnKey = $derived(
    columns.some(({ key }) => key === SUMMARY_COLUMN_KEY) ? SUMMARY_COLUMN_KEY : columns[0]?.key,
  );
  const hasCheckboxCell = $derived(showCheckbox && !(env.isSmallScreen || env.isMediumScreen));
</script>

{#snippet titleCell(/** @type {string} */ title)}
  <GridCell class="title">
    <div role="none" class="label">
      <TruncatedText lines={2}><bdi>{title}</bdi></TruncatedText>
    </div>
  </GridCell>
{/snippet}

<GridBody label={_('local_draft.unsaved_drafts')}>
  {#each drafts as draft, index (draft.key)}
    {@const { title, timestamp } = draft}
    <GridRow
      aria-rowindex={index + (viewType === 'table' ? 2 : 1)}
      aria-label={title}
      data-selectable="false"
      onclick={() => {
        openLocalDraft(draft);
      }}
    >
      {#if hasCheckboxCell}
        <GridCell class="checkbox" />
      {/if}
      {#if collection._thumbnailFieldNames.length}
        <GridCell class="image" />
      {/if}
      {#if viewType === 'table'}
        {#each columns as { key } (key)}
          {#if key === titleColumnKey}
            {@render titleCell(title)}
          {:else}
            <GridCell class="column" data-key={key} />
          {/if}
        {/each}
      {:else}
        {@render titleCell(title)}
      {/if}
      <StatusCell>
        <LocalDraftBadge {timestamp} />
        <!-- The row opens the draft on click, and the grid clicks the row on Enter, so neither
        event may reach them from the button. The key event is caught on its way down, as the grid
        would otherwise get it first; the browser still clicks the button -->
        <span
          role="none"
          class="discard"
          onclick={(event) => {
            event.stopPropagation();
          }}
          onkeydowncapture={(event) => {
            if (['Enter', ' '].includes(event.key)) {
              event.stopPropagation();
            }
          }}
        >
          <Button
            variant="ghost"
            size="small"
            iconic
            aria-label={_('local_draft.discard_x', { values: { name: title } })}
            onclick={() => {
              discardingDraft = draft;
              showDiscardDialog = true;
            }}
          >
            {#snippet startIcon()}
              <Icon name="delete" />
            {/snippet}
          </Button>
        </span>
      </StatusCell>
    </GridRow>
  {/each}
</GridBody>

<ConfirmationDialog
  bind:open={showDiscardDialog}
  title={_('local_draft.discard')}
  okLabel={_('discard')}
  onOk={() => {
    discardLocalDraft(/** @type {LocalDraft} */ (discardingDraft));
  }}
>
  {_('local_draft.confirm_discarding', { values: { name: discardingDraft?.title } })}
</ConfirmationDialog>

<style>
  .discard {
    display: contents;
  }
</style>
