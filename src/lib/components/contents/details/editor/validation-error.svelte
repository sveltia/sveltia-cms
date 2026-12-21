<script>
  import { Icon } from '@sveltia/ui';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} [id] Alert ID referenced by `aria-errormessage`.
   * @property {'polite' | 'off'} [live] Value for `aria-live` attribute. Default is "polite".
   * @property {Snippet} children Slot content.
   */

  /** @type {Props} */
  let { id = undefined, live = 'polite', children } = $props();
</script>

<div role="alert" {id} class="validation selectable-text" aria-live={live}>
  <div role="none">
    <Icon name="error" />
    {@render children()}
  </div>
</div>

<style>
  .validation {
    color: var(--sui-color-error-text) !important;
    font-size: var(--sui-font-size-sm);

    div {
      display: flex;
      align-items: center;
      gap: 4px;
      margin: 4px 0 0;

      :global(.icon) {
        flex: none;
        font-size: 16px; /* !hardcoded */
      }
    }
  }
</style>
