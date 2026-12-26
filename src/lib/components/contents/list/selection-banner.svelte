<!--
  @component
  A banner shown above a paginated entry list, like Gmail’s: once every entry on the page is
  selected, it offers to select the entries on the other pages as well, then to clear the selection.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';
  import { tick, untrack } from 'svelte';

  /**
   * @typedef {object} Props
   * @property {{ type: 'page' | 'all', count: number, total: number }} [status] What to say: every
   * entry on the page, or every entry, is selected, with their number and the total. The banner is
   * empty without it.
   * @property {() => void} onSelectAll Select every entry.
   * @property {() => void} onClear Clear the selection.
   * @property {() => void} onFocusLost Move the focus elsewhere, as the button that had it is gone.
   */

  /** @type {Props} */
  let { status = undefined, onSelectAll, onClear, onFocusLost } = $props();

  /** @type {HTMLButtonElement | undefined} */
  let button = $state.raw();

  const message = $derived.by(() => {
    if (!status) {
      return '';
    }

    const key = status.type === 'all' ? 'all_x_entries_selected' : 'all_x_entries_on_page_selected';

    return _(key, { values: { count: status.count } });
  });

  // Checked before the DOM is updated, while the button that may be removed still has the focus
  $effect.pre(() => {
    if (!status && untrack(() => !!button && document.activeElement === button)) {
      tick().then(onFocusLost);
    }
  });
</script>

<!-- The live region is there before its text, or the text wouldn’t be announced -->
<div role="none" class={['selection-banner', { visible: !!status }]}>
  <span role="status">{message}</span>
  {#if status}
    <Button
      bind:element={button}
      variant="link"
      size="small"
      label={status.type === 'all'
        ? _('clear_selection')
        : _('select_all_x_entries', { values: { count: status.total } })}
      onclick={status.type === 'all' ? onClear : onSelectAll}
    />
  {/if}
</div>

<style>
  .selection-banner {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: center;
    gap: 8px;
    text-align: center;
    font-size: var(--sui-font-size-sm);

    &.visible {
      padding: 4px 16px;
      background-color: var(--sui-color-background-secondary);
    }
  }
</style>
