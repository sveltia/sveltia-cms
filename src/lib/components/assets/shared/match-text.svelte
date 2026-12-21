<!--
  @component
  Line shown below the name of an asset found by a search, with the text that explains why, such as
  a caption, when the name doesn’t.
-->
<script>
  import { TruncatedText } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {string} [text] Text. Nothing is shown without it.
   * @property {boolean} [hidden] Whether to hide the line from screen readers, which get the text
   * another way.
   */

  /** @type {Props} */
  let { text = undefined, hidden = false } = $props();
</script>

{#if text}
  <div role="none" class="match" aria-hidden={hidden || undefined}>
    <TruncatedText lines={1}>
      <bdi>{text}</bdi>
    </TruncatedText>
  </div>
{/if}

<style>
  .match {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
