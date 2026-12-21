<!--
  @component
  Text written by the AI model, rendered from Markdown.
-->
<script>
  /**
   * @typedef {object} Props
   * @property {string} html HTML from `renderSafeMarkdown()` or `renderPartialMarkdown()`, which
   * make it safe to show.
   */

  /** @type {Props} */
  let { html } = $props();
</script>

<div role="none" class="body selectable-text">
  {@html html}
</div>

<style>
  .body {
    :global {
      p,
      ul,
      ol,
      pre,
      blockquote,
      table {
        margin: 0 0 8px;
      }

      :last-child {
        margin-bottom: 0;
      }

      ul,
      ol {
        padding-inline-start: 20px;
      }

      img {
        max-width: 100%;
      }

      pre {
        overflow: auto;
      }

      table {
        display: block;
        overflow: auto;
      }
    }
  }
</style>
