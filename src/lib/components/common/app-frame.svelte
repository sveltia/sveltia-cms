<!--
  @component
  Wrapper for something placed directly on the background of the app rather than on the page
  content, so its text and controls stand out on a custom background. It doesn’t affect the layout.
  An element can have the `app-frame` class by itself instead. The styles are in `app-theme.svelte`.
-->
<script>
  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [active] Whether the content is on the background. Default: `true`.
   * @property {Snippet} [children] Content.
   */

  /** @type {Props} */
  let { active = true, children = undefined } = $props();
</script>

<div role="none" class={['wrapper', { 'app-frame': active }]}>
  {@render children?.()}
</div>

<style>
  .wrapper {
    display: contents;
  }
</style>
