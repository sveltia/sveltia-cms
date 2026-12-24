/**
 * Editor components with the `delimiters` option, whose instances run from an opening delimiter to
 * the closing one that balances it, so a component can be nested in itself. The `pattern` is only
 * matched against that part of the text.
 */

import { escapeRegExp } from '@sveltia/utils/string';

import { takesWholeLines } from '$lib/services/contents/fields/rich-text/components/lines';
import { selectOutermostMatches } from '$lib/services/contents/fields/rich-text/components/overlaps';
import { createPairing } from '$lib/services/contents/fields/rich-text/components/pairing';
import { isMultiLinePattern } from '$lib/services/contents/fields/rich-text/components/utils';
import { getCodeRanges } from '$lib/services/contents/fields/rich-text/previews/syntax';
import { getOrCreate } from '$lib/services/utils/cache';
import { createMatcher, getRegex } from '$lib/services/utils/regex';

/**
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 * @import { EditorComponentDelimiters } from '$lib/types/public';
 */

/**
 * @typedef {object} Token
 * @property {'open' | 'close'} type Type of the delimiter.
 * @property {number} index Start index in the text.
 * @property {number} end End index in the text (exclusive).
 * @property {number} order Which delimiter wins where two of the same length start at the same
 * index: the lower one, which is the closing one.
 */

/**
 * @typedef {object} CompiledDelimiters
 * @property {boolean} isBlock Whether the component is a block one, which takes whole lines.
 * @property {RegExp} slicePattern Sticky version of the component pattern, which only matches the
 * whole of a text.
 * @property {RegExp} startPattern Sticky version of the opening delimiter.
 * @property {RegExp} openPattern Global version of the opening delimiter.
 * @property {RegExp} closePattern Global version of the closing delimiter.
 * @property {RegExp} matcher Pattern of the component. See {@link createDelimitedPattern}.
 */

/**
 * Cache of the compiled components, keyed by the delimiters object, then by the component pattern,
 * either as defined or the matcher, as a definition is resolved again each time it’s used.
 * @type {WeakMap<EditorComponentDelimiters, WeakMap<RegExp, CompiledDelimiters>>}
 */
const compiledCache = new WeakMap();

/**
 * Get the source and flags of a delimiter, without the `g` and `y` flags.
 * @param {string | RegExp} delimiter Delimiter. A string is matched literally.
 * @returns {{ source: string, flags: string }} Source and flags.
 */
const parseDelimiter = (delimiter) =>
  typeof delimiter === 'string'
    ? { source: escapeRegExp(delimiter), flags: '' }
    : /** @type {RegExp} */ (getRegex(delimiter));

/**
 * Find the matches of one delimiter, leaving out empty ones.
 * @param {string} text Text.
 * @param {RegExp} pattern Global pattern of the delimiter.
 * @param {object} args Arguments.
 * @param {'open' | 'close'} args.type Type of the delimiter.
 * @param {number} args.order See {@link Token}.
 * @param {number} args.limit Index the matches have to start before.
 * @returns {Token[]} Tokens in the order they appear.
 */
const findDelimiterTokens = (text, pattern, { type, order, limit }) => {
  /** @type {Token[]} */
  const tokens = [];
  // `matchAll()` searches with a copy of the pattern, so `lastIndex` isn’t changed, and only as far
  // as it’s read
  const iterator = text.matchAll(pattern);
  let result = iterator.next();

  while (!result.done && result.value.index < limit) {
    const { 0: match, index } = result.value;

    if (match) {
      tokens.push({ type, index, end: index + match.length, order });
    }

    result = iterator.next();
  }

  return tokens;
};

/**
 * Find the delimiters in the given text. They don’t overlap one another: of those that would, the
 * one starting first wins, then the longer one, then the closing one.
 * @param {string} text Text.
 * @param {CompiledDelimiters} compiled Regular expressions.
 * @param {number} [limit] Index the delimiters have to start before. Those found are the same as
 * the first ones of the whole text.
 * @returns {Token[]} Tokens in the order they appear.
 */
const findTokens = (text, { openPattern, closePattern }, limit = Infinity) =>
  selectOutermostMatches([
    ...findDelimiterTokens(text, closePattern, { type: 'close', order: 0, limit }),
    ...findDelimiterTokens(text, openPattern, { type: 'open', order: 1, limit }),
  ]);

/**
 * Pair each opening delimiter with the closing one that balances it. A delimiter within code is
 * ignored, except in the code starting with an instance itself, which counts for that instance, as
 * a component can be a fenced code block.
 * @param {Token[]} tokens Tokens.
 * @param {TextRange[]} ranges Code ranges, sorted and not overlapping.
 * @returns {Map<number, number>} End index of each instance, keyed by the index of its opening
 * delimiter.
 */
const pairDelimiters = (tokens, ranges) => {
  /** @type {Map<number, number>} */
  const ends = new Map();

  const pairing = createPairing((index, end) => {
    ends.set(index, end);
  });

  let rangeIndex = 0;
  /**
   * The instance starting the code the current token is in, if any, which also counts the
   * delimiters within that code: the depth before it, and the depth within it.
   * @type {{ index: number, target: number, depth: number } | undefined}
   */
  let fenced;

  tokens.forEach(({ type, index, end }) => {
    while (rangeIndex < ranges.length && ranges[rangeIndex][1] <= index) {
      rangeIndex += 1;
    }

    const rangeStart = ranges[rangeIndex]?.[0];
    const isOpen = type === 'open';

    if (index > rangeStart) {
      if (fenced?.index === rangeStart) {
        fenced.depth += isOpen ? 1 : -1;

        if (fenced.depth === 0) {
          ends.set(fenced.index, end);
          fenced = undefined;
          // An instance around it has counted its opening delimiter
          pairing.close(end);
        }
      }

      return;
    }

    // Past the code, the instance starting it needs as many closing delimiters as are left
    if (fenced) {
      pairing.wait(fenced.target - fenced.depth + 1, fenced.index);
      fenced = undefined;
    }

    if (!isOpen) {
      pairing.close(end);
    } else if (index === rangeStart) {
      fenced = { index, target: pairing.open(), depth: 1 };
    } else {
      pairing.wait(pairing.open(), index);
    }
  });

  return ends;
};

/**
 * Match the component pattern against the part of the text between the given indexes.
 * @param {string} text Text.
 * @param {number} start Start index.
 * @param {number} end End index (exclusive).
 * @param {CompiledDelimiters} compiled Regular expressions.
 * @returns {RegExpExecArray | undefined} Match like that of a regular expression run on the whole
 * text, or `undefined` if the pattern doesn’t match the whole part.
 */
const matchSlice = (text, start, end, { slicePattern }) => {
  slicePattern.lastIndex = 0;

  const match = slicePattern.exec(text.slice(start, end));

  return match ? Object.assign(match, { index: start, input: text }) : undefined;
};

/**
 * Match a component with the `delimiters` option at the start of the given text. The editor tries
 * this with the rest of the document on every line, so a text that doesn’t start with the opening
 * delimiter, or has no closing one, is rejected without reading the delimiters. Otherwise, only as
 * many paragraphs are read as it takes to balance them. The text is never cut within a paragraph,
 * where that could change what is code.
 * @param {string} text Text.
 * @param {CompiledDelimiters} compiled Regular expressions.
 * @returns {RegExpExecArray | undefined} Match.
 */
const matchAtStart = (text, compiled) => {
  const { startPattern, closePattern } = compiled;

  startPattern.lastIndex = 0;

  if (!startPattern.test(text)) {
    return undefined;
  }

  // The closing delimiter can’t be where the opening one is. `matchAll()` starts from `lastIndex`,
  // so it’s reset
  closePattern.lastIndex = 1;

  const firstClose = closePattern.exec(text);

  closePattern.lastIndex = 0;

  if (!firstClose) {
    return undefined;
  }

  // Nothing can be balanced before the first closing delimiter
  let length = firstClose.index / 2;
  /** @type {number | undefined} */
  let end;

  while (end === undefined && length < text.length) {
    const breakIndex = text.indexOf('\n\n', Math.max(length * 2, 1000));

    length = breakIndex === -1 ? text.length : breakIndex;

    const tokens = findTokens(text, compiled, length);
    const [first] = tokens;

    if (first?.index !== 0 || first.type !== 'open') {
      return undefined;
    }

    end = pairDelimiters(tokens, getCodeRanges(text.slice(0, length))).get(0);
  }

  return end ? matchSlice(text, 0, end, compiled) : undefined;
};

/**
 * Find the instances of a compiled component in the given text.
 * @param {string} text Text.
 * @param {CompiledDelimiters} compiled Regular expressions.
 * @returns {RegExpExecArray[]} Matches in the order they appear.
 */
const findAll = (text, compiled) => {
  const tokens = findTokens(text, compiled);

  // Looked for only if there is an opening delimiter, as it takes a scan of the whole text
  const ends = tokens.some(({ type }) => type === 'open')
    ? pairDelimiters(tokens, getCodeRanges(text))
    : new Map();

  /** @type {RegExpExecArray[]} */
  const matches = [];
  let lastEnd = 0;
  /** Index of the first line break at or after the last instance checked. */
  let lineBreak = -1;

  tokens.forEach(({ index }) => {
    const end = ends.get(index);

    if (end === undefined || index < lastEnd) {
      return;
    }

    // A block instance takes whole lines, and an inline one is within a line
    if (compiled.isBlock) {
      // A newline at the end of the instance only ends its last line
      if (!takesWholeLines(text, index, text[end - 1] === '\n' ? end - 1 : end)) {
        return;
      }
    } else {
      if (lineBreak < index) {
        const found = text.indexOf('\n', index);

        lineBreak = found === -1 ? text.length : found;
      }

      if (end > lineBreak) {
        return;
      }
    }

    const match = matchSlice(text, index, end, compiled);

    if (match) {
      matches.push(match);
      lastEnd = end;
    }
  });

  return matches;
};

/**
 * Get the regular expressions of a component, compiling them the first time.
 * @param {RegExp} pattern Component pattern, as defined or returned by
 * {@link createDelimitedPattern}.
 * @param {EditorComponentDelimiters} delimiters Delimiters.
 * @returns {CompiledDelimiters} Regular expressions.
 */
const compile = (pattern, delimiters) => {
  const byPattern = getOrCreate(compiledCache, delimiters, () => new WeakMap());

  return getOrCreate(byPattern, pattern, () => {
    const plainPattern = /** @type {RegExp} */ (getRegex(pattern));
    const { source, flags } = plainPattern;
    const open = parseDelimiter(delimiters.open);
    const close = parseDelimiter(delimiters.close);
    const isBlock = isMultiLinePattern(plainPattern);

    const compiled = /** @type {CompiledDelimiters} */ ({
      isBlock,
      // The non-capturing group keeps the numbers of the groups, and the lookahead makes a lazy
      // group go on to the end of the text
      slicePattern: new RegExp(`(?:${source})(?![\\s\\S])`, `${flags}y`),
      startPattern: new RegExp(open.source, `${open.flags}y`),
      openPattern: new RegExp(open.source, `${open.flags}g`),
      closePattern: new RegExp(close.source, `${close.flags}g`),
    });

    compiled.matcher = createMatcher(
      plainPattern,
      isBlock ? (text) => matchAtStart(text, compiled) : (text) => findAll(text, compiled)[0],
    );
    byPattern.set(compiled.matcher, compiled);

    return compiled;
  });
};

/**
 * Find the instances of a component with the `delimiters` option in the given text. An instance
 * within another one is part of it, while one within an opening delimiter that isn’t an instance,
 * e.g. because it’s not closed, is still found. A block instance takes whole lines, and an inline
 * one is within a line.
 * @param {string} text Text.
 * @param {RegExp} pattern Component pattern.
 * @param {EditorComponentDelimiters} delimiters Delimiters.
 * @returns {RegExpExecArray[]} Matches in the order they appear.
 */
export const findDelimitedMatches = (text, pattern, delimiters) =>
  findAll(text, compile(pattern, delimiters));

/**
 * Create the pattern of a component with the `delimiters` option. Like the pattern as defined, it
 * tells a block component from an inline one with its flags and source. A block one only matches at
 * the start of a text, and an inline one finds the first instance anywhere in it.
 * @param {RegExp} pattern Component pattern.
 * @param {EditorComponentDelimiters} delimiters Delimiters.
 * @returns {RegExp} Regular expression.
 */
export const createDelimitedPattern = (pattern, delimiters) => compile(pattern, delimiters).matcher;
