<!--
  @component
  Column of the inputs of an AI provider or model dialog. It shows the problem with the input,
  if any, once the user has typed something.
-->
<script>
  import { _ } from '@sveltia/i18n';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open, which resets the typing.
   * @property {string | undefined} problem Key of the problem, e.g. `missing_name`, among
   * `prefs.ai.custom_models.error`.
   * @property {Snippet} children Inputs.
   */

  /** @type {Props} */
  const { open, problem, children } = $props();

  let touched = $state(false);

  $effect(() => {
    if (open) {
      touched = false;
    }
  });
</script>

<!-- `input` events bubble from the inputs -->
<div
  role="none"
  class="fields"
  oninput={() => {
    touched = true;
  }}
>
  {@render children()}
  {#if problem && touched}
    <div role="alert" class="error">{_(`prefs.ai.custom_models.error.${problem}`)}</div>
  {/if}
</div>

<style lang="scss">
  .fields {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .error {
    color: var(--sui-color-error-text);
    font-size: var(--sui-font-size-sm);
  }
</style>
