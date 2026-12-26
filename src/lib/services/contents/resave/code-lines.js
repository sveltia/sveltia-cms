/**
 * Find the lines of the code blocks in a Markdown value, both indented and fenced, taking the list
 * items and quoted blocks they’re in into account. The rich text editor supports neither indented
 * code nor a fence right after a list or blockquote marker.
 */

import {
  BLOCK_START_REGEX,
  getLines,
  HEADING_UNDERLINE_REGEX,
  SINGLE_LINE_BLOCK_REGEX,
} from '$lib/services/contents/fields/rich-text/components/lines';
import {
  isFenceClose,
  matchFenceOpen,
} from '$lib/services/contents/fields/rich-text/previews/syntax';

/**
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 */

/**
 * Number of columns a line of code is indented by, which is also the width of a tab.
 */
const CODE_INDENT = 4;
/**
 * Regular expression to match a blockquote marker.
 */
const QUOTE_MARKER_REGEX = /^ *> ?/;
/**
 * Regular expression to match the marker of a list item or a footnote, along with the space after
 * it.
 */
const ITEM_MARKER_REGEX = /^ *(?:([-*+]|\d{1,9}[.)])( +|$)|\[\^[^\]]+\]:)/;
/**
 * Regular expression to match a list marker that can end a paragraph.
 */
const INTERRUPTING_MARKER_REGEX = /^(?:[-*+]|1[.)])$/;
/**
 * Regular expression to match a fence.
 */
const FENCE_REGEX = /`{3}|~{3}/;

/**
 * @typedef {object} Container
 * @property {number} [width] Number of columns the content of a list item is indented by. It’s
 * `undefined` for a blockquote.
 * @property {boolean} [isEmpty] Whether a list item has no content yet.
 */

/**
 * Replace the tabs in a line with spaces, so an index is a column.
 * @param {string} line Line.
 * @returns {string} Line without tabs.
 */
const expandTabs = (line) =>
  line
    .split('\t')
    .reduce(
      (text, part) => `${text}${' '.repeat(CODE_INDENT - (text.length % CODE_INDENT))}${part}`,
    );

/**
 * Get the number of spaces at the start of the given text.
 * @param {string} text Text.
 * @returns {number} Number of spaces.
 */
const getIndent = (text) => /** @type {RegExpMatchArray} */ (text.match(/^ */))[0].length;

/**
 * Find the lines of the code blocks.
 * @param {string} value Value.
 * @param {object} [options] Options.
 * @param {boolean} [options.hasIndentedCode] Whether an indented line can be code, which it
 * can’t be in MDX.
 * @returns {{ ranges: TextRange[], nestedFenceRanges: TextRange[] }} Range of each line, and those
 * of the lines in a fenced code block that starts after a list or blockquote marker, which
 * `getCodeRanges()` doesn’t recognize. A range starts with the line break before the line, so any
 * index on the line is after the start of the range, except for the first line of a fenced code
 * block, whose range starts with the fence, as a component can be the whole block.
 * @see https://spec.commonmark.org/0.31.2/#container-blocks
 */
export const findCodeLines = (value, { hasIndentedCode = true } = {}) => {
  /** @type {TextRange[]} */
  const ranges = [];
  /** @type {TextRange[]} */
  const nestedFenceRanges = [];
  /**
   * Quoted blocks and list items the current line is in, the outermost first.
   * @type {Container[]}
   */
  const containers = [];
  /** @type {ReturnType<typeof matchFenceOpen>} */
  let fence;
  let isNestedFence = false;
  let isInParagraph = false;
  /**
   * Check if the given text is indented like code.
   * @param {string} text Text.
   * @returns {boolean} Result.
   */
  const isIndented = (text) => hasIndentedCode && getIndent(text) >= CODE_INDENT;

  /**
   * Find the current containers a line goes on with.
   * @param {string} line Line.
   * @returns {{ count: number, content: string }} Number of the containers, and the line without
   * their markers and indentation.
   */
  const matchContainers = (line) => {
    let content = line;

    const count = containers.findIndex((container) => {
      const { width, isEmpty } = container;

      if (width === undefined) {
        const [marker] = (!isIndented(content) && content.match(QUOTE_MARKER_REGEX)) || [''];

        content = content.slice(marker.length);

        return !marker;
      }

      // A blank line is part of an item, unless there’s nothing else in it
      if (!content.trim()) {
        return !!isEmpty;
      }

      if (getIndent(content) < width) {
        return true;
      }

      container.isEmpty = false;
      content = content.slice(width);

      return false;
    });

    return { count: count === -1 ? containers.length : count, content };
  };

  /**
   * Add the blockquote or list item that starts with the given text to the containers.
   * @param {string} text Text.
   * @returns {string | undefined} Content without the marker, or `undefined` if there is none.
   */
  const openContainer = (text) => {
    if (isIndented(text) || SINGLE_LINE_BLOCK_REGEX.test(text)) {
      return undefined;
    }

    const [quoteMarker] = text.match(QUOTE_MARKER_REGEX) ?? [];

    if (quoteMarker) {
      containers.push({});

      return text.slice(quoteMarker.length);
    }

    const [prefix, marker, space = ''] = text.match(ITEM_MARKER_REGEX) ?? [];

    if (!prefix) {
      return undefined;
    }

    // A footnote
    if (!marker) {
      containers.push({ width: CODE_INDENT });

      return text.slice(prefix.length).trimStart();
    }

    const isEmpty = prefix.length === text.length;

    if (isInParagraph && (isEmpty || !INTERRUPTING_MARKER_REGEX.test(marker))) {
      return undefined;
    }

    // The content of an item that starts with code is right after the marker and a space
    const width =
      isEmpty || isIndented(space.slice(1)) ? prefix.length - space.length + 1 : prefix.length;

    containers.push({ width, isEmpty });

    return text.slice(width);
  };

  /**
   * Read a line.
   * @param {string} line Line without tabs.
   * @returns {'fence' | 'code' | undefined} Whether the line is the first one of a fenced code
   * block, or another line of code.
   */
  const readLine = (line) => {
    const { count, content: outerContent } = matchContainers(line);
    let content = outerContent;

    if (count === containers.length) {
      if (fence) {
        if (!isIndented(content) && isFenceClose(content, fence)) {
          fence = undefined;
        }

        return 'code';
      }
    } else {
      // A paragraph can go on without the markers
      if (
        isInParagraph &&
        content.trim() &&
        (isIndented(content) ||
          (!BLOCK_START_REGEX.test(content) && !SINGLE_LINE_BLOCK_REGEX.test(content)))
      ) {
        return undefined;
      }

      containers.splice(count);
      fence = undefined;
      isInParagraph = false;
    }

    let innerContent = openContainer(content);

    while (innerContent !== undefined) {
      content = innerContent;
      isInParagraph = false;
      innerContent = openContainer(content);
    }

    if (!content.trim()) {
      isInParagraph = false;

      return undefined;
    }

    if (isIndented(content)) {
      return isInParagraph ? undefined : 'code';
    }

    fence = matchFenceOpen(content);

    if (fence) {
      isInParagraph = false;

      return 'fence';
    }

    isInParagraph = !(
      SINGLE_LINE_BLOCK_REGEX.test(content) ||
      (isInParagraph && HEADING_UNDERLINE_REGEX.test(content))
    );

    return undefined;
  };

  getLines(value).forEach(({ text, start, end }) => {
    const wasInFence = !!fence;
    const type = readLine(expandTabs(text));

    if (!type) {
      return;
    }

    /** @type {TextRange} */
    const range = [type === 'fence' ? start + text.search(FENCE_REGEX) : start - 1, end];

    ranges.push(range);

    if (type === 'fence') {
      isNestedFence = !matchFenceOpen(text);
    }

    // An indented line isn’t in a fence
    if (isNestedFence && (type === 'fence' || wasInFence)) {
      nestedFenceRanges.push(range);
    }
  });

  return { ranges, nestedFenceRanges };
};
