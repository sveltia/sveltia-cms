<!--
  @component
  Card on the workflow page for a draft that only exists in this browser. Clicking it opens the
  draft in the editor, where it can be saved. It has no pull request, so it can’t be dragged.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import LocalDraftBadge from '$lib/components/contents/list/local-draft-badge.svelte';
  import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
  import { openLocalDraft } from '$lib/services/contents/draft/local-drafts';
  import { formatMonthDay } from '$lib/services/utils/date';

  /**
   * @import { LocalDraft } from '$lib/services/contents/draft/local-drafts';
   */

  /**
   * @typedef {object} Props
   * @property {LocalDraft} draft Draft.
   * @property {() => void} onDiscard Discard button click handler.
   */

  /** @type {Props} */
  let { draft, onDiscard } = $props();

  /* v8 ignore start -- the app locale is always set once the UI strings are loaded */
  // A draft is only listed while its collection exists. `appLocale.current` is a key, because the
  // labels can be localized
  const collectionLabel = $derived(
    appLocale.current
      ? getCollectionLabel(
          /** @type {NonNullable<ReturnType<typeof getCollection>>} */ (
            getCollection(draft.collectionName)
          ),
          { useSingular: true },
        )
      : '',
  );
  /* v8 ignore stop */
</script>

<div role="listitem" class="card">
  <button
    type="button"
    class="summary"
    aria-label={draft.title}
    onclick={() => {
      openLocalDraft(draft);
    }}
  >
    <span role="none" class="collection"><bdi>{collectionLabel}</bdi></span>
    <span role="none" class="title"><bdi>{draft.title}</bdi></span>
  </button>
  <footer role="none">
    <div role="none" class="meta">
      <span role="none">{formatMonthDay(draft.timestamp, appLocale.current)}</span>
      <LocalDraftBadge timestamp={draft.timestamp} />
    </div>
    <Button
      variant="ghost"
      size="small"
      iconic
      aria-label={_('local_draft.discard_x', { values: { name: draft.title } })}
      onclick={() => {
        onDiscard();
      }}
    >
      {#snippet startIcon()}
        <Icon name="delete" />
      {/snippet}
    </Button>
  </footer>
</div>

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    padding: 8px 12px;
    background-color: var(--sui-color-background);
  }

  .summary {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font-family: inherit;
    text-align: start;
    cursor: pointer;
  }

  .collection,
  .meta {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .title {
    font-size: var(--sui-font-size-md);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .meta {
    display: flex;
    align-items: center;
    gap: 6px;
  }
</style>
