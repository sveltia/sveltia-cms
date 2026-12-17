<!--
  @component
  The layout of a list in the configuration editor, with its toolbar, along with the settings of the
  item selected, which go below the list if there isn’t enough room next to it.
-->
<script>
  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {Snippet} list List and its toolbar.
   * @property {Snippet} settings Settings of the item selected, if any, starting with an `<h3>`.
   */

  /** @type {Props} */
  let { list, settings } = $props();
</script>

<div role="none" class="wrapper">
  <div role="none" class="list">
    {@render list()}
  </div>
  <div role="none" class="settings">
    {@render settings()}
  </div>
</div>

<style>
  .wrapper {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 24px;
  }

  .list {
    display: flex;
    flex: 0 1 320px;
    flex-direction: column;
    gap: 8px;
    min-width: 240px;
  }

  .settings {
    flex: 1 1 480px;
    min-width: 0;

    > :global(h3) {
      margin: 0 0 16px;
      font-size: var(--sui-font-size-large);
    }
  }
</style>
