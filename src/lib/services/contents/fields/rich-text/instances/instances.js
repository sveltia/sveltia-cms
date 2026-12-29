/**
 * Find the instances of editor components in a Markdown value the way the rich text editor imports
 * them, along with where they are, so they can be rewritten in place.
 */

import { findSyntaxTokens } from '@sveltia/ui';

import { isCustomComponentId } from '$lib/services/contents/fields/rich-text/components/definitions';
import { getLines } from '$lib/services/contents/fields/rich-text/components/lines';
import {
  findMatches,
  matchBlockAtStart,
} from '$lib/services/contents/fields/rich-text/components/matches';
import { selectOutermostMatches } from '$lib/services/contents/fields/rich-text/components/overlaps';
import { getPropsFromMatch } from '$lib/services/contents/fields/rich-text/components/props';
import {
  findTextSegments,
  isAnchoredPattern,
} from '$lib/services/contents/fields/rich-text/instances/segments';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 */

/**
 * Markers that can precede the content of a line, like a heading, list item or blockquote, which
 * the editor doesn’t pass on to the components.
 */
const LINE_PREFIX_REGEX = /^[ \t]*(?:(?:>[ \t]*|(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]+))+/;
/**
 * Regular expression to match a table row with a pipe at both ends, which can be in a blockquote.
 */
const TABLE_ROW_REGEX = /^[ \t>]*\|.*\|[ \t]*$/;
/**
 * Regular expression to match the delimiter row of a table, like `| --- | :-: |` or `--- | ---`.
 */
const TABLE_DELIMITER_ROW_REGEX = /^(?=.*\|)[ \t>|:-]*-[ \t|:-]*$/;

/**
 * @typedef {object} Instance
 * @property {ResolvedEditorComponentDefinition} def Component definition.
 * @property {RegExpMatchArray} match Match the field values are read from.
 * @property {number} index Start index.
 * @property {number} end End index (exclusive), without a newline at the end of the match.
 * @property {number} order Index of the definition, used as a tie-breaker.
 * @property {string} trailing Newlines at the end of the match, which are kept.
 * @property {boolean} [isProtected] Whether the instance can’t be changed because of where it is,
 * like in a style sheet or an indented code block.
 * @property {boolean} [isUnreadable] Whether the value has syntax that can’t be read, in which case
 * every instance is protected.
 */

/**
 * Find the pieces of syntax, like the statements, expressions and tags of MDX. The editor keeps
 * them as they are, so what’s in them isn’t a component.
 * @param {string} value Value, without equations.
 * @param {TextEditorSyntax} syntax Syntax of the field.
 * @returns {{ ranges: TextRange[], hasError: boolean }} Ranges, and whether there is syntax that
 * can’t be read, in which case nothing is found after it.
 */
export const findSyntaxRanges = (value, syntax) => {
  const { tokens, errorIndex } = findSyntaxTokens(value, syntax);

  return {
    ranges: tokens.map(({ start, end }) => [start, end]),
    hasError: errorIndex !== undefined,
  };
};

/**
 * Check if the given index is within a table, where a pipe ends a cell unless it’s escaped.
 * @param {string} value Value.
 * @param {number} index Index.
 * @returns {boolean} Result.
 */
export const isWithinTable = (value, index) => {
  const lines = value.split('\n');
  const lineIndex = value.slice(0, index).split('\n').length - 1;

  if (TABLE_ROW_REGEX.test(lines[lineIndex])) {
    return true;
  }

  // The pipes at both ends are optional with a delimiter row, which is right below the header row
  const start = lines.findLastIndex((line, i) => i < lineIndex && !line.trim()) + 1;
  const end = lines.findIndex((line, i) => i > lineIndex && !line.trim());

  return lines
    .slice(start, end === -1 ? undefined : end)
    .some((line) => TABLE_DELIMITER_ROW_REGEX.test(line));
};

/**
 * Match a block component at the start of the given text, setting apart the newlines at its end.
 * @param {string} text Text.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @returns {{ core: string, trailing: string, match: RegExpMatchArray } | undefined} Matched text
 * without the newlines at its end, the newlines, and the match the values are read from.
 */
export const matchBlockInstance = (text, def) => {
  const { matchString = '', match } = matchBlockAtStart(text, def) ?? {};
  const core = matchString.replace(/\n+$/, '');

  return core && match ? { core, trailing: matchString.slice(core.length), match } : undefined;
};

/**
 * Find the instances of the block components, which start on a line of their own. The first
 * definition that matches at a line wins, as in the editor.
 * @param {string} value Value.
 * @param {ResolvedEditorComponentDefinition[]} defs Definitions of the block components.
 * @param {object} options Options.
 * @param {(index: number) => boolean} options.isLiteral Function to check if the syntax at the
 * given index is literal text.
 * @param {(def: ResolvedEditorComponentDefinition) => void} options.onSkip Function called
 * with the definition of an instance that’s skipped because its `fromBlock` has thrown.
 * @returns {Instance[]} Instances.
 */
export const findBlockInstances = (value, defs, { isLiteral, onSkip }) => {
  /** @type {Instance[]} */
  const instances = [];

  for (
    let index = 0;
    index < value.length;
    index = value.indexOf('\n', index) + 1 || value.length
  ) {
    // As in the editor, a component can’t start on an empty line, so a pattern that allows leading
    // whitespace doesn’t take the blank line before an instance into it
    if (index >= (instances.at(-1)?.end ?? 0) && value[index] !== '\n' && !isLiteral(index)) {
      const text = value.slice(index);

      defs.some((def, order) => {
        const found = matchBlockInstance(text, def);

        if (!found) {
          return false;
        }

        // `fromBlock` has thrown, so another component may take the lines
        if (isCustomComponentId(def.id) && !getPropsFromMatch(def, found.match)) {
          onSkip(def);

          return false;
        }

        const end = index + found.core.length;

        instances.push({ def, match: found.match, index, end, order, trailing: found.trailing });

        return true;
      });
    }
  }

  return instances;
};

/**
 * Get the ranges of the lines of a value, without the markers of the block each line is in, which
 * the editor doesn’t pass on to the components.
 * @param {string} value Value.
 * @returns {TextRange[]} Ranges.
 */
export const getLineContentRanges = (value) =>
  getLines(value).map(({ text, start, end }) => {
    const [prefix = ''] = text.match(LINE_PREFIX_REGEX) ?? [];

    return /** @type {TextRange} */ ([start + prefix.length, end]);
  });

/**
 * Find the instances of the inline components, which are matched in the content of each line.
 * @param {string} value Value.
 * @param {ResolvedEditorComponentDefinition[]} defs Definitions of the inline components.
 * @param {object} options Options.
 * @param {(index: number) => boolean} options.isLiteral Function to check if the syntax at the
 * given index is literal text.
 * @param {Instance[]} options.blocks Block instances, which the lines of are not searched.
 * @param {TextRange[]} options.rawLineRanges Ranges of the lines the editor keeps as raw source,
 * where a component is only read at the start or the end of the line.
 * @param {TextRange[]} options.cuts Ranges of the code, equations, link destinations, tags and
 * other syntax, which split the text of a line.
 * @returns {Instance[]} Instances.
 */
export const findInlineInstances = (value, defs, { isLiteral, blocks, rawLineRanges, cuts }) => {
  /** @type {Instance[]} */
  const candidates = [];

  /**
   * Add the matches of a component in a part of the value.
   * @param {string} text Text.
   * @param {number} offset Index of the text in the value.
   * @param {ResolvedEditorComponentDefinition} def Component definition.
   * @param {number} order Index of the definition.
   */
  const add = (text, offset, def, order) => {
    [...findMatches(text, def)].forEach((match) => {
      const index = offset + match.index;
      const end = index + match[0].length;

      if (match[0] && !match[0].includes('\n')) {
        candidates.push({ def, match, index, end, order, trailing: '' });
      }
    });
  };

  const lines = getLineContentRanges(value);

  defs.forEach((def, order) => {
    // A tag is read with the syntax, which takes the context of the whole value
    if (def.tag) {
      add(value, 0, def, order);

      return;
    }

    lines.forEach(([start, end]) => {
      add(value.slice(start, end), start, def, order);
    });
  });

  // An anchored pattern is matched against each piece of text the other components leave
  const allCuts = [
    ...cuts,
    ...candidates
      .filter(({ index }) => !isLiteral(index))
      .map(({ index, end }) => /** @type {TextRange} */ ([index, end])),
  ];

  const anchoredDefs = [...defs.entries()].filter(
    ([, { tag, pattern }]) => !tag && isAnchoredPattern(pattern),
  );

  if (anchoredDefs.length) {
    lines.forEach((line) => {
      if (!rawLineRanges.some(([start, end]) => line[0] >= start && line[0] <= end)) {
        findTextSegments(value, line, allCuts).forEach(([start, end]) => {
          anchoredDefs.forEach(([order, def]) => {
            add(value.slice(start, end), start, def, order);
          });
        });
      }
    });
  }

  /**
   * Check if the editor reads a component where the given candidate is. In a line kept as raw
   * source, the source wins over a component, unless that starts the line, which leaves the rest of
   * the line as text, or the only one ends the line.
   * @param {Instance} candidate Candidate.
   * @returns {boolean} Result.
   */
  const isRead = ({ index, end }) => {
    const [start, lineEnd] =
      rawLineRanges.find((range) => index >= range[0] && end <= range[1]) ?? [];

    if (start === undefined) {
      return true;
    }

    const lineCandidates = candidates.filter(
      (c) => c.index >= start && c.index < /** @type {number} */ (lineEnd),
    );

    return (
      lineCandidates.some((c) => c.index === start) ||
      (end === lineEnd && lineCandidates.every((c) => c.index >= index))
    );
  };

  return selectOutermostMatches(
    candidates.filter(
      (candidate) =>
        !isLiteral(candidate.index) &&
        !blocks.some((block) => candidate.index < block.end && candidate.end > block.index) &&
        isRead(candidate),
    ),
  );
};
