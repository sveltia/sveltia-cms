import { findSyntaxTokens } from '@sveltia/ui';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 * @import { SyntaxToken } from '$lib/types/private';
 */

/**
 * Function to get the Markdown to show in place of a piece of syntax.
 * @callback TokenReplacer
 * @param {string} markdown Markdown the syntax is in.
 * @param {SyntaxToken} token Token.
 * @returns {string} Markdown.
 */

/**
 * Function to find the ranges of the Markdown to remove, which a syntax can need besides replacing
 * its tokens.
 * @callback RangeFinder
 * @param {string} markdown Markdown.
 * @param {SyntaxToken[]} tokens Tokens of the syntax that are replaced.
 * @returns {TextRange[]} Ranges to remove.
 */

/**
 * Escape every ASCII punctuation character in the given text with a character reference, so it’s
 * read as text in both Markdown and HTML.
 * @param {string} text Text.
 * @returns {string} Escaped text.
 */
export const escapeText = (text) =>
  text.replace(/[!-/:-@[-`{-~]/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * Create inline code that’s read the same way in both Markdown and HTML.
 * @param {string} source Source.
 * @returns {string} HTML.
 */
export const toInlineCode = (source) => `<code>${escapeText(source.replace(/\s+/g, ' '))}</code>`;

/**
 * Regular expression to match the start of a Markdown string up to within the destination of a
 * link or an image.
 */
const IN_DESTINATION_REGEX = /\]\([ \t]*(?:<[^<>\n]*|[^\s()<>]*)$/;

/**
 * Get the Markdown to show in place of a piece of any syntax: the source as inline code, except
 * for a statement or a comment, which is removed, as it doesn’t show on the site. In the
 * destination of a link, where code would break the link, a tag or expression becomes `#`.
 * @type {TokenReplacer}
 */
const replaceToken = (markdown, { type, start, end }) => {
  if (type !== 'expression' && type !== 'tag') {
    return '';
  }

  // Only the line the syntax starts on is looked at, rather than all that comes before it
  return IN_DESTINATION_REGEX.test(markdown.slice(markdown.lastIndexOf('\n', start) + 1, start))
    ? '#'
    : toInlineCode(markdown.slice(start, end));
};

/**
 * Convert a value with a syntax to Markdown for the preview, which can’t run any code or render
 * what the site does: a statement and a comment are removed, while any other piece of syntax, like
 * a tag or an expression, is shown as code. A syntax can replace the pieces its own way, and remove
 * more.
 * @param {string} markdown Markdown with the syntax.
 * @param {TextEditorSyntax} syntax Syntax.
 * @param {object} [options] Options.
 * @param {TextRange[]} [options.excludedRanges] Ranges left as is, like the source of an editor
 * component, which has its own preview.
 * @param {TokenReplacer} [options.replaceToken] Function to replace a token. Default: the source
 * as inline code, or nothing for a statement or comment.
 * @param {RangeFinder} [options.findRanges] Function to find the ranges to remove.
 * @returns {string} Markdown.
 */
export const convertSyntaxToMarkdown = (
  markdown,
  syntax,
  { excludedRanges = [], replaceToken: replace = replaceToken, findRanges } = {},
) => {
  const { tokens } = findSyntaxTokens(markdown, syntax);

  /**
   * Check if the given range is outside the excluded ones.
   * @param {number} start Start index.
   * @param {number} end End index.
   * @returns {boolean} Result.
   */
  const isIncluded = (start, end) =>
    !excludedRanges.some(([rangeStart, rangeEnd]) => start < rangeEnd && end > rangeStart);

  const targets = tokens.filter(({ start, end }) => isIncluded(start, end));

  const edits = [
    ...(findRanges?.(markdown, targets) ?? [])
      // A range can be within a piece of syntax that spans lines
      .filter(
        ([start, end]) =>
          isIncluded(start, end) &&
          !targets.some((token) => start < token.end && end > token.start),
      )
      .map(([start, end]) => ({ start, end, text: '' })),
    ...targets.map((token) => ({
      start: token.start,
      end: token.end,
      text: replace(markdown, token),
    })),
  ].sort((a, b) => a.start - b.start);

  let result = '';
  let index = 0;

  edits.forEach(({ start, end, text }) => {
    result += markdown.slice(index, start);

    // A `<` right before the syntax is text, but would start a tag along with what comes after the
    // syntax once that’s removed or replaced, like `<{/**/}img onerror=…>`. The preview may not be
    // sanitized, and the value can come from a URL; see `sanitizeDynamicValue()`
    // A `#` can’t start a tag, and the `<` before it can be that of a link destination
    if (result.endsWith('<') && text !== '#') {
      result = result.replace(/(?<!\\)((?:\\\\)*)\\?<$/, '$1&lt;');
    }

    result += text;
    index = end;
  });

  return result + markdown.slice(index);
};
