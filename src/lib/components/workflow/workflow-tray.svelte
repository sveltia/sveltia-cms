<!--
  @component
  Render a titled list of cards listed apart from the Editorial Workflow board’s columns, such as
  the pending deletions below it. The `--column-count` custom property, inherited from the board,
  decides the number of tracks of the list.
-->
<script>
  import { Group } from '@sveltia/ui';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} title Localized title of the tray, which also labels the list.
   * @property {string} id ID of the heading, which labels the group.
   * @property {boolean} [top] Whether the tray is placed above the columns rather than below them.
   * @property {boolean} [single] Whether the board has a single column.
   * @property {boolean} [changeSets] Whether the tray lists change sets, which take a whole row
   * each.
   * @property {Snippet} children Cards, each with the `listitem` role.
   */

  /** @type {Props} */
  let { title, id, top = false, single = false, changeSets = false, children } = $props();
</script>

<div role="none" class={['tray', { top, single }]}>
  <Group class="group" aria-labelledby={id}>
    <header role="none">
      <h3 role="none" {id}>{title}</h3>
    </header>
    <div role="list" class={['entries', { 'change-sets': changeSets }]} aria-label={title}>
      {@render children()}
    </div>
  </Group>
</div>

<style>
  /*
   * Entries awaiting removal, and merged ones the site hasn’t caught up with, are listed in trays
   * below the board rather than as extra columns: they have no stages to move through, and a
   * column would take a share of the width for something rare
   */

  .tray {
    flex: none;
    display: flex;
    flex-direction: column;
    max-height: 33%;
    border-block-start: 1px solid var(--sui-color-border-secondary);
    background-color: var(--sui-color-background);

    &.top {
      border-block-start: 0;
      border-block-end: 1px solid var(--sui-color-border-secondary);
    }

    :global {
      .group {
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
    }

    header {
      display: flex;
      align-items: center;
      padding: 0 16px;
      height: 40px;
      background-color: var(--sui-color-background-tertiary);

      h3 {
        font-size: var(--sui-font-size-xl);
      }
    }

    /* Mirror the board’s track count, so a card here is the same size as one in a column */
    .entries {
      display: grid;
      grid-template-columns: repeat(var(--column-count), 1fr);
      gap: 8px;
      padding: 8px;
      overflow-y: auto;

      @media (width < 768px) {
        grid-template-columns: 1fr;
      }
    }
  }

  /*
   * With a single column, as with Preview Workflow, the cards would be stretched across the page,
   * so they’re laid out in the same grid as in the column
   */

  .tray.single .entries {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    align-content: start;
  }

  /* A change set takes a whole row, as its card holds more than a column has room for */
  .tray .entries.change-sets {
    grid-template-columns: 1fr;
  }
</style>
