<!--
  @component
  Show a warning if the value of a Markdown/RichText field holding MDX has a tag without its
  counterpart, or syntax that can’t be read, as the site would fail to build. The value can still be
  saved, as it can’t be ruled out that the site supports the syntax.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, findMdxIssue } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {string} value MDX.
   */

  /** @type {Props} */
  let { value } = $props();

  /** @type {ReturnType<typeof findMdxIssue>} */
  let issue = $state.raw();

  // Wait until the user pauses typing, as a tag being typed in the raw mode isn’t closed yet
  $effect(() => {
    const currentValue = value;

    const timeout = window.setTimeout(() => {
      issue = findMdxIssue(currentValue);
    }, 500);

    return () => {
      window.clearTimeout(timeout);
    };
  });
</script>

{#if issue}
  {@const { type, line, tag = '' } = issue}
  <div role="none" class="warning">
    <Alert status="warning">{_(`mdx_issue.${type}`, { values: { line, tag } })}</Alert>
  </div>
{/if}

<style>
  .warning {
    margin-block-start: 8px;
  }
</style>
