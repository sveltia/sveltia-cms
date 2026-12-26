<!--
  @component
  Icon with a small badge over its top corner showing a count, for an icon-only button. The badge is
  hidden from screen readers, so the button’s label has to say what is counted.
-->
<script>
  import { Icon } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {string} name Icon name.
   * @property {number} [count] Number to be shown, capped at `99+`. No badge is shown without it,
   * or when it’s zero.
   */

  /** @type {Props} */
  let { name, count = 0 } = $props();
</script>

<span role="none" class="badged-icon">
  <Icon {name} />
  {#if count}
    <span class="badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>
  {/if}
</span>

<style>
  .badged-icon {
    position: relative;
    display: inline-flex;
  }

  /*
   * The digits are 7px tall and the browser puts them on a whole pixel, so an odd height is needed
   * to center them vertically.
   */

  .badge {
    position: absolute;
    inset-block-start: -6px;
    inset-inline-end: -8px;
    border-radius: 8px;
    padding: 0 4px;
    min-width: 15px;
    height: 15px;
    background-color: var(--cms-highlight-color);
    color: var(--cms-highlight-text-color);
    font-size: 10px;
    line-height: 15px;
    text-align: center;
    pointer-events: none;
  }
</style>
