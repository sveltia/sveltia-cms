<!--
  @component
  A row of a form in the configuration editor: the name of an option, and its input.
-->
<script>
  import RequiredMark from '$lib/components/common/required-mark.svelte';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} name Option name.
   * @property {string} labelId ID given to the element with the name, to label the input with.
   * @property {boolean} [required] Whether the option is required.
   * @property {Snippet} children Input.
   */

  /** @type {Props} */
  let { name, labelId, required = false, children } = $props();
</script>

<div role="none" class="option">
  <div role="none" class="label">
    <code id={labelId}>{name}</code>
    {#if required}
      <RequiredMark />
    {/if}
  </div>
  <div role="none" class="input">
    {@render children()}
  </div>
</div>

<style>
  .option {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 8px 16px;
    max-width: 960px;
  }

  .label {
    flex: 1 1 320px;
    min-width: 0;
  }

  .input {
    display: flex;
    flex: 1 1 320px;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }
</style>
