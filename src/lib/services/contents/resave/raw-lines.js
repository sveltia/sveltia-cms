/**
 * Find the lines of a Markdown value that the rich text editor keeps as raw source: those of HTML
 * blocks and the link reference definitions.
 */

import {
  getLines,
  HEADING_UNDERLINE_REGEX,
  SINGLE_LINE_BLOCK_REGEX,
} from '$lib/services/contents/fields/rich-text/components/lines';
import {
  isFenceClose,
  matchFenceOpen,
  startsHTMLBlock,
} from '$lib/services/contents/fields/rich-text/previews/syntax';

/**
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 */

/**
 * Start and end conditions of the HTML blocks that can have a blank line in them: a raw text
 * element, a comment, a processing instruction, a CDATA section or a declaration.
 * @type {[start: RegExp, end: RegExp][]}
 * @see https://spec.commonmark.org/0.31.2/#html-blocks
 */
const HTML_BLOCK_CONDITIONS = [
  [/^ {0,3}<(?:script|pre|style|textarea)(?:[ \t>]|$)/i, /<\/(?:pre|script|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<!\[CDATA\[/, /\]\]>/],
  [/^ {0,3}<![a-z]/i, />/],
];

/**
 * Regular expression to match the end tag of a raw text element, which doesn’t start an HTML block.
 */
const RAW_TEXT_END_TAG_REGEX = /^ {0,3}<\/(?:script|pre|style|textarea)\b/i;

/**
 * Regular expression to match a link reference definition on a single line, other than a footnote.
 * @see https://spec.commonmark.org/0.31.2/#link-reference-definitions
 */
const LINK_DEFINITION_REGEX = new RegExp(
  [
    String.raw`^ {0,3}(?!\[\^)\[(?:[^\\[\]]|\\.)+\]:[ \t]*(?:<[^<>]*>|[^\s<]\S*)`,
    String.raw`(?:[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*$`,
  ].join(''),
);

/**
 * Find the lines the editor keeps as raw source. A fenced code block isn’t one of them.
 * @param {string} value Value.
 * @returns {TextRange[]} Range of each line, without the newline.
 */
export const findRawLineRanges = (value) => {
  /** @type {TextRange[]} */
  const ranges = [];
  /** @type {ReturnType<typeof matchFenceOpen>} */
  let fence;
  /**
   * End condition of the current HTML block: a regular expression, `null` for a blank line, or
   * `undefined` outside an HTML block.
   * @type {RegExp | null | undefined}
   */
  let blockEnd;
  let isInParagraph = false;
  let canStartDefinition = true;

  /**
   * Check if a line outside fenced code blocks is raw source.
   * @param {string} line Line.
   * @returns {boolean} Result.
   */
  const isRawLine = (line) => {
    const endsParagraph =
      !line.trim() ||
      SINGLE_LINE_BLOCK_REGEX.test(line) ||
      (isInParagraph && HEADING_UNDERLINE_REGEX.test(line));

    const isDefinition = canStartDefinition && LINK_DEFINITION_REGEX.test(line);

    canStartDefinition = isDefinition || endsParagraph;

    if (blockEnd === null && !line.trim()) {
      blockEnd = undefined;
    }

    if (blockEnd === undefined) {
      blockEnd = HTML_BLOCK_CONDITIONS.find(([start]) => start.test(line))?.[1];

      if (
        !blockEnd &&
        !RAW_TEXT_END_TAG_REGEX.test(line) &&
        startsHTMLBlock(line, { afterParagraph: isInParagraph })
      ) {
        blockEnd = null;
      }
    }

    if (blockEnd === undefined) {
      isInParagraph = !endsParagraph;

      return isDefinition;
    }

    if (blockEnd?.test(line)) {
      blockEnd = undefined;
    }

    isInParagraph = false;

    return true;
  };

  getLines(value).forEach(({ text, start, end }) => {
    if (fence) {
      if (isFenceClose(text, fence)) {
        fence = undefined;
      }
    } else {
      fence = matchFenceOpen(text);

      if (fence) {
        // The text before and after a code block is read on its own
        blockEnd = undefined;
        isInParagraph = false;
        canStartDefinition = true;
      } else if (isRawLine(text)) {
        ranges.push([start, end]);
      }
    }
  });

  return ranges;
};
