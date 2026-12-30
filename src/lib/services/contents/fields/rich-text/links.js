/**
 * Change the URLs of the links in the value of a RichText or Markdown field in place. Everything
 * else is kept as written.
 */

import {
  findLinkAndTagMatches,
  findLinkDefinitionMatches,
} from '$lib/services/contents/fields/rich-text/instances/link-ranges';
import { findLiteralRanges } from '$lib/services/contents/fields/rich-text/instances/protected-ranges';
import { findTextRanges } from '$lib/services/contents/fields/rich-text/instances/text-ranges';
import { isEscaped, isWithinRanges } from '$lib/services/contents/fields/rich-text/previews/syntax';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';
import { decodeHTMLEntities, replaceAttributeValue } from '$lib/services/utils/html';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 * @import { RichTextValueFormat } from '$lib/types/public';
 */

/**
 * Function called for each link with the URL, or the URL without the query and fragment, with the
 * escapes of Markdown and HTML removed but still percent-encoded as written. It returns the URL to
 * replace it with, not encoded, or `undefined` to leave it as is.
 * @typedef {(url: string) => string | undefined} LinkURLCallback
 */

/**
 * Regular expression testing if a value may have a link: an inline one, a reference definition or
 * an HTML one.
 */
const LINK_REGEX = /\]\(|\]:|<a\s/i;
/**
 * Regular expression to match a URL up to the query or fragment. A `#` can also be in a numeric
 * character reference, like `&#39;`.
 */
const URL_PATH_REGEX = /^(?:&#(?=x?[\da-f]+;)|[^?#])*/i;
/**
 * Regular expression to match a backslash escape in a Markdown link destination.
 */
const BACKSLASH_ESCAPE_REGEX = /\\([!-/:-@[-`{-~])/g;
/**
 * Regular expression to match a character that would end a link destination or an attribute value,
 * or start something else in Markdown, MDX or a template language. A new URL is made from the
 * values of another entry, so it must not be able to break out of the link.
 */
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARACTER_REGEX = /[\s\x00-\x1f\x7f<>"'`\\{}|]/g;
/**
 * Regular expression to match a URL with no parentheses other than pairs that aren’t nested, which
 * don’t end a link destination.
 */
const BALANCED_REGEX = /^(?:[^()]|\([^()]*\))*$/;

/**
 * Percent-encode an ASCII character, including those `encodeURIComponent()` leaves alone, or
 * another whitespace character.
 * @param {string} character Character.
 * @returns {string} Encoded character.
 */
const encodeCharacter = (character) => {
  const code = character.charCodeAt(0);

  return code < 0x80
    ? `%${code.toString(16).toUpperCase().padStart(2, '0')}`
    : encodeURIComponent(character);
};

/**
 * Write a new URL in the form of the one it replaces: with or without a trailing slash, and with
 * the spaces and other characters percent-encoded or not.
 * @param {string} newURL New URL.
 * @param {string} url URL as written.
 * @param {boolean} isAttribute Whether the URL is in an HTML attribute.
 * @returns {string} URL to write.
 */
const formatURL = (newURL, url, isAttribute) => {
  const path = newURL.replace(/\/+$/, '');
  const hasTrailingSlash = !path || url.endsWith('/');
  // The root path always has a slash, so the one in it tells nothing about how URLs are written
  const slashed = url === '/' ? newURL : `${path}${hasTrailingSlash ? '/' : ''}`;

  const encoded = slashed.replace(UNSAFE_CHARACTER_REGEX, (character) =>
    character === ' ' && url.includes(' ') ? character : encodeCharacter(character),
  );

  const localized = /%[89a-f][\da-f]/i.test(url)
    ? encoded.toWellFormed().replace(/[^\0-\x7f]+/g, encodeURIComponent)
    : encoded;

  if (isAttribute) {
    return localized.replaceAll('&', '&amp;');
  }

  return (
    BALANCED_REGEX.test(localized) ? localized : localized.replace(/[()]/g, encodeCharacter)
  ).replace(/&(?=#?\w+;)/g, '&amp;');
};

/**
 * Get the new URL of a link.
 * @param {string} url URL as written.
 * @param {LinkURLCallback} callback Callback.
 * @param {boolean} [isAttribute] Whether the URL is in an HTML attribute rather than Markdown.
 * @returns {string | undefined} URL to write, or `undefined` if there’s nothing to change.
 */
const getNewURL = (url, callback, isAttribute = false) => {
  const [path] = /** @type {RegExpMatchArray} */ (url.match(URL_PATH_REGEX));

  // The whole URL first, as a page can be a part of another one, like `/faq#shipping`
  return [...new Set([url, path])]
    .map((part) => {
      const text = isAttribute ? part : part.replace(BACKSLASH_ESCAPE_REGEX, '$1');
      const newURL = callback(decodeHTMLEntities(text));

      return newURL === undefined
        ? undefined
        : `${formatURL(newURL, part, isAttribute)}${url.slice(part.length)}`;
    })
    .find((newURL) => newURL !== undefined);
};

/**
 * Find the ranges of a value in which nothing is a link.
 * @param {string} value Value.
 * @param {object} options Options. See {@link updateRichTextLinks}.
 * @param {RichTextValueFormat} options.format Value format.
 * @param {TextEditorSyntax} [options.syntax] Syntax of the field.
 * @param {boolean} [options.hasMath] Whether the field can have equations.
 * @returns {{ codeRanges: TextRange[], excludedRanges: TextRange[] } | undefined} Ranges of the
 * code, and those of anything to leave alone, code included. `undefined` if the value can’t be
 * read.
 */
const findExcludedRanges = (value, { format, syntax, hasMath }) => {
  if (format === 'html') {
    return { codeRanges: [], excludedRanges: findLiteralRanges(value, []) };
  }

  const ranges = findTextRanges(value, { syntax, hasMath });

  if (ranges.hasError) {
    return undefined;
  }

  const codeRanges = [...ranges.codeRanges, ...ranges.codeLineRanges];

  return {
    codeRanges,
    excludedRanges: [
      ...codeRanges,
      ...ranges.mathRanges,
      ...ranges.syntaxRanges,
      ...findLiteralRanges(value, codeRanges, syntax),
    ],
  };
};

/**
 * Pass the URL of each link in the value of a RichText or Markdown field to the given callback, and
 * replace it with the result. A link can be an inline one, a link reference definition, or an HTML
 * `<a>` element. The text and title, the query and fragment, and everything outside the links are
 * kept as written, and so is anything that looks like a link in code, a comment, an equation or a
 * tag of a template language.
 * @param {string} value Field value.
 * @param {object} options Options.
 * @param {RichTextValueFormat} options.format Value format, as returned by `getValueFormat()`.
 * @param {TextEditorSyntax} [options.syntax] Syntax of the field, as returned by
 * `getFieldSyntax()`. A value with syntax that can’t be read is left alone.
 * @param {boolean} [options.hasMath] Whether the field can have equations.
 * @param {LinkURLCallback} callback Callback.
 * @returns {string} New value, or the original one if nothing is replaced.
 */
export const updateRichTextLinks = (value, { format, syntax, hasMath }, callback) => {
  if (!LINK_REGEX.test(value)) {
    return value;
  }

  const ranges = findExcludedRanges(value, { format, syntax, hasMath });

  if (!ranges) {
    return value;
  }

  const { codeRanges, excludedRanges } = ranges;
  // A capitalized tag is a component in MDX
  const linkTagRegex = syntax?.name === mdxEditorSyntax.name ? /^<a\s/ : /^<a\s/i;
  const linkMatches = findLinkAndTagMatches(value, codeRanges);
  /** @type {{ start: number, end: number, text: string }[]} */
  const edits = [];

  /**
   * Get where the URL of a Markdown link is, without any angle brackets.
   * @param {RegExpExecArray} match Match with a `destination` group.
   * @param {number} offset Where to look for the destination in the match.
   * @returns {{ start: number, end: number }} Position in the value.
   */
  const getURLPosition = ({ 0: markup, index, groups }, offset) => {
    const { destination } = /** @type {Record<string, string>} */ (groups);
    const bracketLength = destination.startsWith('<') ? 1 : 0;
    const start = index + markup.indexOf(destination, offset);

    return { start: start + bracketLength, end: start + destination.length - bracketLength };
  };

  /**
   * Add the change to the URL of a Markdown link, if any.
   * @param {{ start: number, end: number }} position Position of the URL.
   */
  const updateURL = ({ start, end }) => {
    const text = getNewURL(value.slice(start, end), callback);

    if (text !== undefined) {
      edits.push({ start, end, text });
    }
  };

  linkMatches.forEach((match) => {
    const { 0: markup, index, groups: { image, text } = {} } = match;

    if (isWithinRanges(index, excludedRanges)) {
      return;
    }

    if (linkTagRegex.test(markup)) {
      const tag = replaceAttributeValue(markup, 'href', (url, quote) => {
        const newURL = getNewURL(url, callback, true);

        // With an equals sign in a value without quotes, it’s no longer a tag in Markdown
        return quote ? newURL : newURL?.replaceAll('=', '&#61;');
      });

      if (tag !== markup) {
        edits.push({ start: index, end: index + markup.length, text: tag });
      }
    } else if (
      format !== 'html' &&
      markup.startsWith(']') &&
      image === undefined &&
      !isEscaped(value, index) &&
      // The text can start in code, like in `[a`](/b)
      !isWithinRanges(index - text.length - 1, excludedRanges)
    ) {
      updateURL(getURLPosition(match, 2));
    }
  });

  if (format !== 'html') {
    findLinkDefinitionMatches(value, codeRanges).forEach((match) => {
      const position = getURLPosition(match, match[1].length + 3);

      // What looks like a definition can be in an attribute of a tag, or have a link in it. A URL
      // in angle brackets can itself look like a tag, though
      const overlapping = linkMatches.some(({ 0: { length }, index }) => {
        const end = index + length;

        return (
          index < position.end &&
          end > position.start &&
          !(index === position.start - 1 && end === position.end + 1)
        );
      });

      if (!overlapping && !isWithinRanges(match.index, excludedRanges)) {
        updateURL(position);
      }
    });
  }

  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end), value);
};
