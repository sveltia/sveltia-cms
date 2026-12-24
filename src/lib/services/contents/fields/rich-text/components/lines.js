/**
 * Regular expression to match a line that is a block on its own, a heading or a thematic break, so
 * the line after it isn’t in the same paragraph.
 */
export const SINGLE_LINE_BLOCK_REGEX =
  /^ {0,3}(?:#{1,6}(?=[ \t]|$)|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;
/**
 * Regular expression to match the underline of a heading, which follows a paragraph line.
 */
export const HEADING_UNDERLINE_REGEX = /^ {0,3}(?:=+|-+)[ \t]*$/;
/**
 * Regular expression to match the start of a block that ends a paragraph, even without the markers
 * of the blockquote or the indentation of the list item the paragraph is in.
 */
export const BLOCK_START_REGEX = /^ *(?:>|`{3}|~{3}|(?:[-*+]|\d{1,9}[.)])(?: |$))/;

/**
 * Regular expression to match the delimiter row of a table, which has at least one pipe.
 */
export const TABLE_DELIMITER_REGEX =
  /^(?:[ \t]*>)*[ \t]*\|?(?:[ \t]*:?-+:?[ \t]*\|)+(?:[ \t]*:?-+:?)?[ \t]*$/;

/**
 * Regular expression source to match the markers and indentation of the quotes and list items
 * a line is in.
 */
const CONTAINER_PREFIX_SOURCE = String.raw`^(?:[ \t>]|(?:[-*+]|\d{1,9}[.)])[ \t])*`;

/**
 * Regular expression to match the markers and indentation of the quotes and list items a line
 * is in.
 */
export const CONTAINER_PREFIX_REGEX = new RegExp(CONTAINER_PREFIX_SOURCE);
/**
 * Regular expression source to match the start of the content of a line, after any blockquote and
 * list markers.
 */
export const CONTENT_START_SOURCE = `(?<=${CONTAINER_PREFIX_SOURCE})`;

/**
 * Regular expression to match the rest of a line with nothing but spaces and tabs.
 */
const BLANK_LINE_REST_REGEX = /[ \t]*(?=\n|$)/y;

/**
 * @typedef {object} Line
 * @property {string} text Text, without the newline.
 * @property {number} start Start index in the value.
 * @property {number} end End index in the value, without the newline.
 */

/**
 * Split a value into lines, along with where they are.
 * @param {string} value Value.
 * @returns {Line[]} Lines.
 */
export const getLines = (value) => {
  let offset = 0;

  return value.split('\n').map((text) => {
    const start = offset;
    const end = start + text.length;

    offset = end + 1;

    return { text, start, end };
  });
};

/**
 * Get the start of the line the given index is on.
 * @param {string} text Text.
 * @param {number} index Index.
 * @returns {number} Index the line starts at.
 */
export const getLineStart = (text, index) => text.slice(0, index).lastIndexOf('\n') + 1;

/**
 * Get the rest of the line the given index is on.
 * @param {string} text Text.
 * @param {number} index Index, which is the start of the line to get all of it.
 * @returns {string} Text, without the newline.
 */
export const getLine = (text, index) => text.slice(index).split('\n', 1)[0];

/**
 * Get the line above the given one.
 * @param {string} text Text.
 * @param {number} lineStart Index the given line starts at.
 * @returns {string} Line, which is empty if the given line is the first one.
 */
export const getPreviousLine = (text, lineStart) =>
  lineStart ? getLine(text, getLineStart(text, lineStart - 1)) : '';

/**
 * Check if a part of a text takes whole lines, as a block element does: it starts a line, and only
 * spaces and tabs follow it on its last line.
 * @param {string} text Text.
 * @param {number} start Start index of the part.
 * @param {number} end End index of the part (exclusive).
 * @returns {boolean} Result.
 */
export const takesWholeLines = (text, start, end) => {
  BLANK_LINE_REST_REGEX.lastIndex = end;

  return (start === 0 || text[start - 1] === '\n') && BLANK_LINE_REST_REGEX.test(text);
};
