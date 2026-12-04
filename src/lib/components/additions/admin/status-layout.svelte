<!--
  @component
  The body of an Administration section that reports the state of a Git service connection, the
  GitHub App or the Gitea/Forgejo/GitLab bot accounts: a column of paragraphs, a details list and
  subsections with a heading, styled alike in both sections.
-->
<script>
  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {Snippet} children Content.
   */

  /** @type {Props} */
  let { children } = $props();
</script>

<div role="none" class="status">
  {@render children()}
</div>

<style>
  .status {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 960px;

    & > :global(.button) {
      align-self: flex-start;
    }

    :global {
      h3,
      p,
      dl {
        margin: 0;
      }

      h3 {
        margin-top: 12px;
        font-size: var(--sui-font-size-large);
      }

      dl {
        display: grid;
        grid-template-columns: max-content auto;
        gap: 8px 16px;
      }

      dt {
        color: var(--sui-secondary-foreground-color);
      }

      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }

      .loading {
        color: var(--sui-secondary-foreground-color);
      }

      .warning {
        color: var(--sui-warning-foreground-color);
      }
    }
  }
</style>
