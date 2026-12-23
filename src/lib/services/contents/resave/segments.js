/**
 * Split a line of Markdown into the pieces of text the rich text editor imports on their own, so a
 * component with an anchored pattern, like `/^{{< video (.*?) >}}$/`, can be found in each.
 */

/**
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 */

/**
 * Regular expression to match a line the editor imports as a table row.
 */
const TABLE_ROW_REGEX = /^\|.+\|\s?$/;
/**
 * Regular expression to match the content of a table cell, which ends at a pipe that isn’t escaped.
 */
const TABLE_CELL_REGEX = /(?:\\.|[^\\|])+/g;

/**
 * Regular expression to match formatted text, like `**bold**`, capturing the delimiter. An
 * underscore within a word isn’t one.
 */
const FORMATTED_TEXT_REGEX =
  /(?<!\\|[^\W_](?=_))(\*{1,3}|_{1,3}|~~|==)(?=\S).*?[^\s\\]\1(?!(?<=_)[^\W_])/g;

/**
 * Regular expression to match the anchors of a pattern, along with what isn’t an anchor: an escaped
 * character and a character class.
 */
const ANCHOR_REGEX = /\\.|\[(?:\\.|[^\]\\])*\]|[$^]/gs;

/**
 * Check if the given pattern has an anchor, so it matters where the text starts and ends.
 * @param {RegExp} pattern Pattern.
 * @returns {boolean} Result.
 */
export const isAnchoredPattern = ({ source }) =>
  (source.match(ANCHOR_REGEX) ?? []).some((part) => part === '^' || part === '$');

/**
 * Get the parts of a range outside the given ones.
 * @param {TextRange} range Range.
 * @param {TextRange[]} cuts Ranges to leave out.
 * @returns {TextRange[]} Ranges.
 */
const cutRange = ([start, end], cuts) => {
  /** @type {TextRange[]} */
  const parts = [];
  let cursor = start;

  cuts
    .filter((cut) => cut[0] < end && cut[1] > start)
    .sort((a, b) => a[0] - b[0])
    .forEach((cut) => {
      parts.push([cursor, cut[0]]);
      cursor = Math.max(cursor, cut[1]);
    });

  return [...parts, [cursor, end]];
};

/**
 * Split a piece of text at the formatted text in it, like `**bold**`, which can be nested.
 * @param {string} value Value the text is in.
 * @param {TextRange} range Range of the text.
 * @returns {TextRange[]} Range itself, the ones around the formatted text, and the ones in it.
 */
const splitFormattedText = (value, [start, end]) => {
  const matches = [...value.slice(start, end).matchAll(FORMATTED_TEXT_REGEX)].map(
    ({ 0: { length }, 1: delimiter, index }) => ({
      outer: /** @type {TextRange} */ ([start + index, start + index + length]),
      inner: /** @type {TextRange} */ ([
        start + index + delimiter.length,
        start + index + length - delimiter.length,
      ]),
    }),
  );

  return [
    [start, end],
    ...(matches.length
      ? cutRange(
          [start, end],
          matches.map(({ outer }) => outer),
        )
      : []),
    ...matches.flatMap(({ inner }) => splitFormattedText(value, inner)),
  ];
};

/**
 * Find the pieces of text in a line: the content of each table cell, the links, tags, code and
 * other components as well as the text around them, link text and formatted text.
 * @param {string} value Value the line is in.
 * @param {TextRange} content Range of the line, without its block markers.
 * @param {TextRange[]} cuts Ranges that split the text, such as tags and other components.
 * @returns {TextRange[]} Ranges, which can be within one another.
 */
export const findTextSegments = (value, [contentStart, contentEnd], cuts) => {
  const content = value.slice(contentStart, contentEnd);

  /** @type {TextRange[]} */
  const cells = TABLE_ROW_REGEX.test(content)
    ? [...content.matchAll(TABLE_CELL_REGEX)].map(({ 0: cell, index }) => {
        const start = contentStart + index + cell.length - cell.trimStart().length;

        return [start, start + cell.trim().length];
      })
    : [[contentStart, contentEnd]];

  const segments = cells.flatMap((cell) => cutRange(cell, cuts));

  // A component can look like a tag or an expression itself
  const formatted = [
    ...cells,
    ...cuts.filter(([start, end]) => start >= contentStart && end <= contentEnd),
    ...segments,
  ].flatMap((segment) => splitFormattedText(value, segment));

  // Link text, which ends where the destination has been cut off
  const linked = segments
    .filter(([, end]) => value[end] === ']')
    .map(([, end]) => /** @type {TextRange} */ ([value.lastIndexOf('[', end) + 1, end]))
    .filter(([start]) => start > contentStart);

  // The same range can come from more than one of them
  const ranges = new Map([...formatted, ...linked].map((range) => [range.join(), range]));

  return [...ranges.values()].filter(([start, end]) => start < end);
};
