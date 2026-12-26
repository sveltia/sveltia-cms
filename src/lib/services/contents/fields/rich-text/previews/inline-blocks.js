/**
 * Find where the blocks of a Markdown value end, so inline syntax like a code span, which can’t
 * cross them, isn’t read across them. A line is taken to go on with the block before unless it
 * clearly starts a new one.
 */

import {
  getLines,
  HEADING_UNDERLINE_REGEX,
  SINGLE_LINE_BLOCK_REGEX,
  TABLE_DELIMITER_REGEX,
} from '$lib/services/contents/fields/rich-text/components/lines';

/**
 * Regular expression to match the markers of the block quotes a line is in.
 */
const QUOTE_MARKERS_REGEX = /^(?:[ \t]*>[ \t]?)*/;
/**
 * Regular expression to match the marker of a list item, along with the space around it.
 */
const ITEM_MARKER_REGEX = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
/**
 * Regular expression to match a list marker that can end a paragraph.
 */
const INTERRUPTING_MARKER_REGEX = /^(?:[-*+]|1[.)])$/;
/**
 * Regular expression to match the fence of a code block, without the fence of a code span that has
 * a backtick later on the line.
 */
const FENCE_REGEX = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;
/**
 * Regular expression to match a pipe separating the cells of a table row.
 */
const CELL_SEPARATOR_REGEX = /(?<!\\)\|/g;

/**
 * Get the markers of the block quotes at the start of a line.
 * @param {string} line Line.
 * @returns {{ depth: number, content: string }} Number of the quotes and the rest of the line.
 */
const readQuotes = (line) => {
  const [markers] = /** @type {RegExpMatchArray} */ (line.match(QUOTE_MARKERS_REGEX));

  return { depth: markers.split('>').length - 1, content: line.slice(markers.length) };
};

/**
 * Find the indexes a new block or table cell starts at.
 * @param {string} markdown Markdown, without the fenced code blocks at the top level.
 * @param {object} options Options.
 * @param {(line: string) => boolean} options.startsHTML Function to check if a line starts an HTML
 * block that can interrupt a paragraph.
 * @returns {number[]} Indexes, sorted. An inline construct can’t contain any of them.
 */
export const findBlockBoundaries = (markdown, { startsHTML }) => {
  const lines = getLines(markdown);
  /** @type {number[]} */
  const boundaries = [];
  let isInParagraph = false;
  let isInTable = false;
  let quoteDepth = 0;
  /**
   * Number of columns the content of the current list item is indented by, if in a list.
   * @type {number | undefined}
   */
  let itemWidth;
  /**
   * Fence of a code block within a block quote or list item, which is taken for a code span.
   * @type {{ fence: string, depth: number } | undefined}
   */
  let nestedFence;

  lines.forEach(({ text, start }, lineIndex) => {
    // Without a carriage return or other trailing space
    const quotes = readQuotes(text.trimEnd());
    let { depth, content } = quotes;
    // A thematic break like `- - -` isn’t a list item
    const item = SINGLE_LINE_BLOCK_REGEX.test(content) ? null : content.match(ITEM_MARKER_REGEX);

    if (nestedFence && depth >= nestedFence.depth && (content.trim() || depth)) {
      if (content.trim().startsWith(nestedFence.fence)) {
        boundaries.push(start + text.length + 1);
        nestedFence = undefined;
        isInParagraph = false;
      }

      return;
    }

    nestedFence = undefined;

    if (!content.trim()) {
      boundaries.push(start);
      isInParagraph = false;
      isInTable = false;
      quoteDepth = depth;

      return;
    }

    const indent = content.length - content.trimStart().length;
    let isNewBlock = depth > quoteDepth;
    let isNewItem = false;

    if (item) {
      const [prefix, spaces, marker] = item;
      const isLessIndented = itemWidth !== undefined && spaces.length < itemWidth;
      const offset = itemWidth === undefined || isLessIndented ? 0 : itemWidth;

      isNewItem =
        !isInParagraph ||
        isLessIndented ||
        (spaces.length - offset <= 3 &&
          INTERRUPTING_MARKER_REGEX.test(marker) &&
          prefix.length < content.length);

      if (isNewItem) {
        const inner = readQuotes(content.slice(prefix.length));

        itemWidth = prefix.length;
        depth += inner.depth;
        ({ content } = inner);
        isNewBlock = true;
      }
    }

    // Without the indentation of the list item the line is in
    const inner = isNewItem ? content : content.slice(Math.min(indent, itemWidth ?? 0));

    const isSingleLine =
      SINGLE_LINE_BLOCK_REGEX.test(inner) ||
      (isInParagraph && !isNewItem && HEADING_UNDERLINE_REGEX.test(inner));

    // A block that isn’t indented and isn’t a list item ends the list
    if (!item && !indent && (!isInParagraph || isSingleLine)) {
      itemWidth = undefined;
    }

    const startsTable =
      !isInTable &&
      text.includes('|') &&
      TABLE_DELIMITER_REGEX.test(lines[lineIndex + 1]?.text ?? '');

    isNewBlock ||= isSingleLine || startsTable || startsHTML(content);
    isInTable = startsTable || (isInTable && !isNewBlock);

    if (isNewBlock || isInTable) {
      boundaries.push(start);
    }

    if (isInTable) {
      [...text.matchAll(CELL_SEPARATOR_REGEX)].forEach(({ index }) => {
        boundaries.push(start + index);
      });
    }

    const [, fence] = content.match(FENCE_REGEX) ?? [];

    if (fence) {
      nestedFence = { fence, depth };
    }

    // The line after a heading or a thematic break starts a new block
    if (isSingleLine) {
      boundaries.push(start + text.length + 1);
    }

    isInParagraph = !isSingleLine;
    // A lazy continuation line has fewer markers than the quote it’s in
    quoteDepth = isNewBlock ? depth : Math.max(depth, quoteDepth);
  });

  return boundaries;
};
