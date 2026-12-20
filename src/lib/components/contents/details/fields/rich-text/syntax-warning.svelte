<!--
  @component
  Show a warning if the value of a Markdown/RichText field with a syntax kept intact, like MDX, has
  a tag without its counterpart, or syntax that can’t be read, as the site would fail to build. The
  value can still be saved, as it can’t be ruled out that the site supports the syntax.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, findSyntaxIssue } from '@sveltia/ui';

  import { findMathRanges, maskEquations } from '$lib/services/contents/fields/rich-text/math';

  /**
   * @import { TextEditorSyntax } from '@sveltia/ui';
   */

  /**
   * @typedef {object} Props
   * @property {string} value Value written in the syntax.
   * @property {TextEditorSyntax} syntax Syntax.
   * @property {boolean} [math] Whether the value can have equations, which are not checked.
   */

  /** @type {Props} */
  let { value, syntax, math = false } = $props();

  /** @type {ReturnType<typeof findSyntaxIssue>} */
  let issue = $state.raw();

  // Wait until the user pauses typing, as a tag being typed in the raw mode isn’t closed yet
  $effect(() => {
    const currentValue = value;
    const currentSyntax = syntax;
    const hasMath = math;

    const timeout = window.setTimeout(() => {
      const ranges = hasMath ? findMathRanges(currentValue, { syntax: currentSyntax }) : [];

      issue = findSyntaxIssue(maskEquations(currentValue, ranges).masked, currentSyntax);
    }, 500);

    return () => {
      window.clearTimeout(timeout);
    };
  });
</script>

{#if issue}
  {const { type, line, tag = '' } = $derived(issue)}
  <div role="none" class="warning">
    <Alert status="warning">{_(`mdx_issue.${type}`, { values: { line, tag } })}</Alert>
  </div>
{/if}

<style>
  .warning {
    margin-block-start: 8px;
  }
</style>
