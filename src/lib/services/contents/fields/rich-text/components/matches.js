/**
 * Match editor components in a Markdown string, for the editor, the preview and the re-save.
 */

import { findDelimitedMatches } from '$lib/services/contents/fields/rich-text/components/delimiters';
import { findInlineMatches } from '$lib/services/contents/fields/rich-text/components/inline-pattern';
import { getLine } from '$lib/services/contents/fields/rich-text/components/lines';
import {
  findTagMatches,
  isTagComponent,
} from '$lib/services/contents/fields/rich-text/components/tag-components';
import { getOrCreate } from '$lib/services/utils/cache';
import { getRegex } from '$lib/services/utils/regex';

/**
 * @import { TagComponent } from '$lib/services/contents/fields/rich-text/components/tag-element';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 */

/**
 * @typedef {object} ComponentMatch
 * @property {ResolvedEditorComponentDefinition} def Matched component definition.
 * @property {RegExpExecArray} match Match result.
 * @property {number} index Start index of the match.
 * @property {number} end End index of the match (exclusive).
 * @property {number} order Index of the definition in the given list, used as a tie-breaker.
 */

/**
 * Cache for global-flag versions of component definition patterns. Keyed by
 * `${pattern.source}|${pattern.flags}` so the same logical pattern always resolves to the same
 * global `RegExp`, even if the pattern object is recreated across reactive evaluations.
 * @type {Map<string, RegExp>}
 */
const globalPatternCache = new Map();
/**
 * Cache of the sticky versions of block component patterns, keyed by the pattern as defined.
 * @type {WeakMap<RegExp, RegExp>}
 */
const stickyPatternCache = new WeakMap();

/**
 * Get the global-flag version of a component pattern, so `matchAll()` can be used. The sticky flag
 * is dropped, as it would only find matches that directly follow one another from the start.
 * @param {RegExp} pattern Component pattern.
 * @returns {RegExp} Global pattern.
 */
const getGlobalPattern = (pattern) => {
  const cacheKey = `${pattern.source}|${pattern.flags}`;

  return getOrCreate(globalPatternCache, cacheKey, () => {
    const { source, flags } = /** @type {RegExp} */ (getRegex(pattern));

    return new RegExp(source, `${flags}g`);
  });
};

/**
 * Find the instances of a component in the given string, just like in the rich text editor. A
 * pattern-based inline component is only matched where its trigger text is found, if any.
 * @param {string} string String to search.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @returns {Iterable<RegExpExecArray>} Matches.
 */
export const findMatches = (string, def) => {
  if (isTagComponent(def)) {
    return findTagMatches(string, /** @type {TagComponent} */ (def));
  }

  // The global pattern below would be built from the source, without the delimiters
  if (def.delimiters) {
    return findDelimitedMatches(string, def.pattern, def.delimiters);
  }

  return def.inlinePattern
    ? findInlineMatches(string, def.pattern, def.inlinePattern)
    : string.matchAll(getGlobalPattern(def.pattern));
};

/**
 * Match a block component at the start of the given text. An instance takes whole lines, so one
 * followed by any text on its last line isn’t matched.
 * @param {string} text Text, from the start of a line.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @returns {{ matchString: string, match: RegExpMatchArray | null } | undefined} Matched text, and
 * the match the field values are read from. The latter is `null` if the pattern doesn’t match the
 * matched text on its own.
 */
export const matchBlockAtStart = (text, def) => {
  const pattern = /** @type {RegExp} */ (getRegex(def.pattern));
  // A tag component and one with delimiters have their own matcher, which only matches at the
  // start. Any other pattern is made sticky so it’s not searched for in the rest of the text
  const hasMatcher = Object.hasOwn(pattern, 'exec');

  const sticky = hasMatcher
    ? pattern
    : getOrCreate(
        stickyPatternCache,
        def.pattern,
        () => new RegExp(pattern.source, `${pattern.flags}y`),
      );

  // A sticky pattern starts where the last match on it has ended
  sticky.lastIndex = 0;

  const stickyMatch = text.match(sticky);
  const [matchString] = stickyMatch ?? [];

  if (!matchString || !text.startsWith(matchString)) {
    return undefined;
  }

  // A newline at the end of the match only ends its last line
  const { length } = matchString.replace(/\n$/, '');

  if (getLine(text, length).trim()) {
    return undefined;
  }

  // A matcher can take what follows the instance into account, e.g. a delimiter with a lookahead,
  // so it may not match the instance on its own
  return { matchString, match: hasMatcher ? stickyMatch : matchString.match(pattern) };
};
