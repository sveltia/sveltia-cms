<!--
  @component
  Last cell of a row in the entry and file lists, which holds badges and buttons. The items are laid
  out in one row with even spacing.
-->
<script>
  import { GridCell } from '@sveltia/ui';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {Snippet} children Badges and buttons.
   */

  /** @type {Props} */
  let { children } = $props();
</script>

<GridCell class="status">
  <div role="none" class="status-items">
    {@render children()}
  </div>
</GridCell>

<style>
  /*
   * Lay out the items in one row with even spacing, rather than the spaces between them, whose
   * width depends on the font. It stays inline, so the cell’s `text-align` still places it
   */

  .status-items {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    vertical-align: middle;
  }
</style>
