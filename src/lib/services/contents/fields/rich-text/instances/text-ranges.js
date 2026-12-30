/**
 * Find the parts of a Markdown value where any other syntax is literal text.
 */

import { findCodeLines } from '$lib/services/contents/fields/rich-text/instances/code-lines';
import { findSyntaxRanges } from '$lib/services/contents/fields/rich-text/instances/instances';
import { findMathRanges, maskEquations } from '$lib/services/contents/fields/rich-text/math';
import { getCodeRanges, maskRanges } from '$lib/services/contents/fields/rich-text/previews/syntax';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 */

/**
 * @typedef {object} TextRanges
 * @property {TextRange[]} codeRanges Ranges of the fenced code blocks and code spans.
 * @property {TextRange[]} codeLineRanges Ranges of the lines of code blocks, including those that
 * `codeRanges` doesn’t have.
 * @property {TextRange[]} mathRanges Ranges of the equations.
 * @property {TextRange[]} syntaxRanges Ranges of the pieces of syntax, like an import, an
 * expression or a tag in MDX.
 * @property {boolean} hasError Whether there is syntax that can’t be read, in which case what
 * follows it can be anything.
 * @property {string} maskedValue Value with the code blocks missing from `codeRanges` blanked out.
 */

/**
 * Find the code, equations and pieces of syntax in a Markdown value.
 * @param {string} value Value.
 * @param {object} options Options.
 * @param {TextEditorSyntax} [options.syntax] Syntax of the field.
 * @param {boolean} [options.hasMath] Whether the field can have equations.
 * @returns {TextRanges} Ranges.
 */
export const findTextRanges = (value, { syntax, hasMath = false }) => {
  const { ranges: codeLineRanges, nestedFenceRanges } = findCodeLines(value, {
    // MDX has no indented code
    hasIndentedCode: syntax?.name !== mdxEditorSyntax.name,
  });

  // The end of a code block after a list or blockquote marker would be taken for the start of one
  const maskedValue = maskRanges(value, nestedFenceRanges);
  const mathRanges = hasMath ? findMathRanges(value, { syntax }) : [];

  // An import, an expression, or the attributes of a tag, e.g. in MDX
  const { ranges: syntaxRanges, hasError } = syntax
    ? findSyntaxRanges(maskEquations(value, mathRanges).masked, syntax)
    : { ranges: [], hasError: false };

  return {
    codeRanges: getCodeRanges(maskedValue),
    codeLineRanges,
    mathRanges,
    syntaxRanges,
    hasError,
    maskedValue,
  };
};
