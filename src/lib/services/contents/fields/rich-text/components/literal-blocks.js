/**
 * Find out whether a line of Markdown is part of a block whose content is literal, like code or raw
 * HTML, where syntax such as the More Tag isn’t read.
 */

import {
  getCodeRanges,
  isWithinHTMLBlock,
  isWithinRanges,
} from '$lib/services/contents/fields/rich-text/previews/syntax';

/**
 * Regex matching a closed HTML comment.
 */
const COMMENT_REGEX = /<!--(?:-?>|[^]*?-->)/g;

/**
 * Regex matching the start of a comment, or the start tag of a raw text element that isn’t closed
 * afterwards. Unlike other HTML blocks, these can contain blank lines, as they only end at their
 * closing syntax. Closed comments have to be removed first.
 * @see https://spec.commonmark.org/0.31.2/#html-blocks
 */
const UNCLOSED_BLOCK_REGEX =
  /^ {0,3}(?:<!--|<(pre|script|style|textarea)(?=[\s>]|$)(?![^]*<\/\1>))/im;

/**
 * Check if the line at the given index is part of a code block or HTML block.
 * @param {string[]} lines Lines of the Markdown.
 * @param {number} lineIndex Index of the line.
 * @returns {boolean} Result.
 */
export const isWithinLiteralBlock = (lines, lineIndex) => {
  const markdown = lines.join('\n');
  const lineStart = lines.slice(0, lineIndex).reduce((sum, { length }) => sum + length + 1, 0);
  const codeRanges = getCodeRanges(markdown);

  // A tag within code doesn’t start an HTML block, so mask the code, keeping the line breaks
  const withoutCode = codeRanges.reduce(
    (text, [start, end]) =>
      text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, 'x') + text.slice(end),
    markdown,
  );

  return (
    isWithinRanges(lineStart, codeRanges) ||
    isWithinHTMLBlock(withoutCode, lineStart) ||
    UNCLOSED_BLOCK_REGEX.test(withoutCode.slice(0, lineStart).replace(COMMENT_REGEX, ''))
  );
};
