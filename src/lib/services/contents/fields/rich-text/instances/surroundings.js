/**
 * Check whether the new text of an editor component would change how the Markdown around it is
 * read, e.g. bold text that can’t be closed any more, or a paragraph that becomes part of the
 * component.
 */

import {
  BLOCK_START_REGEX,
  CONTAINER_PREFIX_REGEX,
  getLine,
  getLineStart,
  getPreviousLine,
  HEADING_UNDERLINE_REGEX,
  SINGLE_LINE_BLOCK_REGEX,
} from '$lib/services/contents/fields/rich-text/components/lines';
import { findRawLineRanges } from '$lib/services/contents/fields/rich-text/instances/raw-lines';
import {
  matchFenceOpen,
  startsHTMLBlock,
} from '$lib/services/contents/fields/rich-text/previews/syntax';

/**
 * @import { Instance } from '$lib/services/contents/fields/rich-text/instances/instances';
 */

/**
 * Regular expression to match the markers of bold, italic, strikethrough or highlighted text.
 */
const MARKER_REGEX = /(?<!\\)(?:\*+|~+|={2})/g;
/**
 * Regular expression to match a marker right after a component, followed by a letter or number.
 */
const MARKER_AFTER_REGEX = /^(\*+|~+|={2})[^\s\p{P}\p{S}]/u;
/**
 * Regular expression to match a marker right before a component, preceded by a letter or number.
 */
const MARKER_BEFORE_REGEX = /[^\s\p{P}\p{S}](\*+|~+|={2})$/u;
const PUNCTUATION_START_REGEX = /^[\p{P}\p{S}]/u;
const PUNCTUATION_END_REGEX = /[\p{P}\p{S}]$/u;
/**
 * Regular expression to match a link, either in Markdown or HTML, or an autolink.
 */
const LINK_REGEX = /(?<!!)\[[^\]]*\][([]|<a[\s>]|<[a-z][a-z\d+.-]+:[^\s<>]*>/i;
/**
 * Regular expression to match the end of the text of a link the preceding text is in.
 */
const LINK_TEXT_END_REGEX = /^(?:[^[\]\\]|\\.|\[[^[\]]*\])*\][([]/s;
/**
 * Regular expression to match the start of the text of a link, not an image, the following text is
 * in.
 */
const LINK_TEXT_START_REGEX = /(?<![!\\])\[(?:[^[\]]|\[[^[\]]*\])*$/;
/**
 * Regular expression to match the open or closing tag of an HTML link.
 */
const LINK_TAG_REGEX = /<\/?a(?=[\s>])/g;
const QUOTE_REGEX = /^ {0,3}>/;
const LIST_ITEM_REGEX = /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]/;
/**
 * Regular expression to match a table, from its delimiter row to the last row. Each row can only be
 * matched in one way, or a long table would take forever.
 */
const TABLE_REGEX = /^(?=.*\|)[ \t|:]*-[ \t|:-]*$(?:\n[^|\n]*\|.*)*$(?![^])/m;

/**
 * Get the text around an instance in the same paragraph.
 * @param {string} value Value.
 * @param {Pick<Instance, 'index' | 'end'>} instance Instance.
 * @returns {{ before: string, after: string }} Text.
 */
export const getParagraph = (value, { index, end }) => ({
  before: value.slice(value.lastIndexOf('\n\n', index) + 1, index),
  after: value.slice(end).split('\n\n', 1)[0],
});

/**
 * Count the occurrences of the given marker in the text before a component. The marker of a list
 * item isn’t counted, as it can’t start or end formatted text.
 * @param {string} text Text up to the component.
 * @param {string} marker Marker.
 * @returns {number} Count.
 */
const countMarkers = (text, marker) =>
  [...text.matchAll(MARKER_REGEX)].filter(
    ({ 0: match, index }) =>
      match === marker &&
      // There is something other than a space on either side, like the component after the text
      (index + match.length === text.length ||
        !!`${text[index - 1] ?? ''}${text[index + match.length]}`.trim()),
  ).length;

/**
 * Check if the new text breaks the formatting around an instance. Between a letter and punctuation,
 * a marker can only start or end formatted text on the side of the letter, so `**@ann**さん` is bold
 * while `**@{ann}**さん` isn’t.
 * @param {string} value Value.
 * @param {Pick<Instance, 'index' | 'end'>} instance Instance.
 * @param {string} core New text.
 * @returns {boolean} Result.
 * @see https://spec.commonmark.org/0.31.2/#emphasis-and-strong-emphasis
 */
const breaksFormatting = (value, instance, core) => {
  const { before, after } = getParagraph(value, instance);
  const original = value.slice(instance.index, instance.end);
  const [, endMarker] = after.match(MARKER_AFTER_REGEX) ?? [];
  const [, startMarker] = before.match(MARKER_BEFORE_REGEX) ?? [];

  return (
    (!!endMarker &&
      PUNCTUATION_END_REGEX.test(core) !== PUNCTUATION_END_REGEX.test(original) &&
      countMarkers(before, endMarker) % 2 === 1) ||
    (!!startMarker &&
      PUNCTUATION_START_REGEX.test(core) !== PUNCTUATION_START_REGEX.test(original) &&
      // The marker itself is counted
      countMarkers(before, startMarker) % 2 === 1 &&
      after.includes(startMarker))
  );
};

/**
 * Check if the new text adds a link to the text of another link, as links can’t be nested.
 * @param {string} value Value.
 * @param {Pick<Instance, 'index' | 'end'>} instance Instance.
 * @param {string} core New text.
 * @returns {boolean} Result.
 */
const nestsLink = (value, instance, core) => {
  if (!LINK_REGEX.test(core) || LINK_REGEX.test(value.slice(instance.index, instance.end))) {
    return false;
  }

  const { before, after } = getParagraph(value, instance);

  return (
    (LINK_TEXT_END_REGEX.test(after) && LINK_TEXT_START_REGEX.test(before)) ||
    before.toLowerCase().match(LINK_TAG_REGEX)?.at(-1) === '<a'
  );
};

/**
 * Check if the new text of an instance breaks the formatted text or the link it’s in.
 * @param {string} value Value.
 * @param {Pick<Instance, 'index' | 'end'>} instance Instance.
 * @param {string} core New text.
 * @returns {boolean} Result.
 */
export const breaksInlineSyntax = (value, instance, core) =>
  breaksFormatting(value, instance, core) || nestsLink(value, instance, core);

/**
 * Check if a line starts a block, so it isn’t part of the paragraph above it.
 * @param {string} line Line.
 * @returns {boolean} Result.
 */
const isBlockStart = (line) =>
  BLOCK_START_REGEX.test(line) ||
  SINGLE_LINE_BLOCK_REGEX.test(line) ||
  startsHTMLBlock(line, { afterParagraph: true });

/**
 * Get the lines above the given one, up to the last blank line or code block.
 * @param {string} text Text.
 * @param {number} lineStart Index the line starts at.
 * @returns {string[]} Lines.
 */
const getLinesAbove = (text, lineStart) => {
  const textAbove = text.slice(0, lineStart);
  const lines = textAbove.slice(textAbove.lastIndexOf('\n\n') + 1).split('\n');

  // Without what’s after the last line break
  return lines.slice(lines.findLastIndex((line) => !!matchFenceOpen(line)) + 1, -1);
};

/**
 * Find the text that follows an instance without a blank line, on the same line or the next one.
 * Other instances in between are skipped.
 * @param {string} text Text.
 * @param {Instance[]} instances Instances in the text.
 * @param {number} instanceIndex Index of the instance in the list.
 * @returns {number | undefined} Index of the text, or `undefined` if there is none.
 */
const findNextText = (text, instances, instanceIndex) => {
  let nextIndex = instanceIndex;
  let index;

  do {
    const { end } = instances[nextIndex];

    const [space] = /** @type {RegExpMatchArray} */ (
      text.slice(end).match(/^[ \t]*(?:\n[ \t>]*)?/)
    );

    index = end + space.length;
    nextIndex += 1;
  } while (instances[nextIndex]?.index <= index);

  return index < text.length && text[index] !== '\n' ? index : undefined;
};

/**
 * Find the start of the line an instance is on if there are only characters used in the markers of
 * quotes and lists before it. The rest of the line isn’t read, as a long one can have thousands of
 * instances.
 * @param {string} text Text.
 * @param {number} index Index of the instance.
 * @returns {number | undefined} Index of the line, or `undefined` if there is any other text.
 */
const findPrefixStart = (text, index) => {
  let start = index;

  while (start && /[\s\d>*+.)-]/.test(text[start - 1])) {
    start -= 1;

    if (text[start] === '\n') {
      return start + 1;
    }
  }

  return start ? undefined : 0;
};

/**
 * Check if the text following an instance is in an HTML block the instance starts, where Markdown
 * is literal text.
 * @param {string} text Text.
 * @param {Instance[]} instances Instances in the text.
 * @param {number} instanceIndex Index of the instance in the list.
 * @returns {boolean} Result.
 */
const isFollowedByRawText = (text, instances, instanceIndex) => {
  const { index, end } = instances[instanceIndex];
  const nextIndex = findNextText(text, instances, instanceIndex);
  const lineStart = findPrefixStart(text, index);

  if (lineStart === undefined) {
    return false;
  }

  const [prefix] = /** @type {RegExpMatchArray} */ (
    text.slice(lineStart, index).match(CONTAINER_PREFIX_REGEX)
  );

  // An HTML block starts at the beginning of the content of a line
  if (nextIndex === undefined || lineStart + prefix.length !== index) {
    return false;
  }

  const nextLineStart = getLineStart(text, nextIndex);
  const nextLine = getLine(text, nextLineStart);
  // The line below is in the same quoted block or list item if it goes on with the markers
  const indent = prefix.replace(/[^>\s]/g, ' ');

  if (nextLineStart > index && !text.startsWith(indent, nextLineStart)) {
    return false;
  }

  // The line below is raw either way
  if (nextLineStart > end && findRawLineRanges(nextLine).length) {
    return false;
  }

  // The lines above can be in an HTML block already, or in a paragraph, which only the tag of a
  // block can end
  const lines = [
    ...(prefix.trim() ? [] : getLinesAbove(text, lineStart)),
    text.slice(index, nextLineStart + nextLine.length).replaceAll(`\n${indent}`, '\n'),
  ].join('\n');

  // Whether the last line is raw
  return findRawLineRanges(lines).at(-1)?.[1] === lines.length;
};

/**
 * Check if a block starting with an instance takes in the line below, which it does without a blank
 * line, or if the instance makes the line above a heading.
 * @param {string} text Text.
 * @param {Instance} instance Instance.
 * @returns {boolean} Result.
 */
const joinsAdjacentLine = (text, { index, end }) => {
  // Only the character before is looked at, as a long line can have thousands of instances
  if (index && text[index - 1] !== '\n') {
    return false;
  }

  const core = text.slice(index, end);
  const lines = core.split('\n');
  const previousLine = getPreviousLine(text, index);
  const nextLine = getLine(text, end).trim() ? '' : (text.slice(end).split('\n', 2)[1] ?? '');

  if (previousLine.trim() && !isBlockStart(previousLine)) {
    const line = lines.find((l) => HEADING_UNDERLINE_REGEX.test(l) || !l.trim() || isBlockStart(l));

    if (line && HEADING_UNDERLINE_REGEX.test(line)) {
      return true;
    }
  }

  if (!nextLine.trim()) {
    return false;
  }

  const isQuote = QUOTE_REGEX.test(/** @type {string} */ (lines.at(-1)));

  return (
    (isQuote && QUOTE_REGEX.test(nextLine)) ||
    ((isQuote || LIST_ITEM_REGEX.test(core) || TABLE_REGEX.test(core)) && !isBlockStart(nextLine))
  );
};

/**
 * Check if the text around an instance is read as part of it.
 * @param {string} text Text.
 * @param {Instance[]} instances Instances in the text.
 * @param {number} instanceIndex Index of the instance in the list.
 * @param {object} options Options.
 * @param {boolean} options.hasHTMLBlocks Whether the syntax has HTML blocks, which MDX hasn’t.
 * @returns {boolean} Result.
 */
export const joinsAdjacentText = (text, instances, instanceIndex, { hasHTMLBlocks }) =>
  joinsAdjacentLine(text, instances[instanceIndex]) ||
  (hasHTMLBlocks && isFollowedByRawText(text, instances, instanceIndex));
