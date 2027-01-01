<!--
  @component
  Primary button to save, with a menu of alternatives if the `popup` snippet is given. A small
  screen has no room for the label, so it’s an icon there, replaced with a turning one while the
  save is in progress. A button that publishes or deletes instead for now keeps its label, as the
  icon wouldn’t say so: it stays the same button, so it doesn’t lose the focus as its action
  changes.
-->
<script>
  import { Button, Icon, SplitButton } from '@sveltia/ui';

  import SpinnerIcon from '$lib/components/common/spinner-icon.svelte';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} label Label, which names the button even if it’s shown as an icon.
   * @property {boolean} [saving] Whether the save is in progress.
   * @property {boolean} [keepLabel] Whether to show the label on a small screen as well, because
   * the button does something other than saving.
   * @property {Snippet} [popup] Menu of the alternatives.
   */

  /** @type {Props & Record<string, any>} */
  let { label, saving = false, keepLabel = false, popup = undefined, ...restProps } = $props();

  const iconic = $derived(env.isSmallScreen && !keepLabel);
</script>

{#snippet icon()}
  <span role="none" class="save-icon">
    {#if saving}
      <SpinnerIcon />
    {:else}
      <Icon name="send" class="send" />
    {/if}
  </span>
{/snippet}

{#if popup}
  <SplitButton
    {...restProps}
    variant="primary"
    {label}
    {iconic}
    startIcon={iconic ? icon : undefined}
    {popup}
  />
{:else}
  <Button {...restProps} variant="primary" {label} {iconic} startIcon={iconic ? icon : undefined} />
{/if}

<style>
  .save-icon {
    display: contents;

    /* The paper plane points the way the text runs */
    :global(.icon.send:dir(rtl)) {
      transform: scaleX(-1);
    }
  }

  /* Hidden from view, but it still names the button */
  :global(button.iconic:has(> .save-icon) > .label) {
    position: absolute;
    overflow: hidden;
    clip-path: inset(50%);
    width: 1px;
    height: 1px;
  }
</style>
