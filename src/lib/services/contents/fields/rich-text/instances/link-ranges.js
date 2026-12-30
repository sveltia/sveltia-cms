/**
 * Find the link destinations, HTML tags, comments and autolinks in a Markdown value.
 */

import { CONTENT_START_SOURCE } from '$lib/services/contents/fields/rich-text/components/lines';

/**
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 */

/**
 * Regular expression source to match the place before a character that isn’t escaped.
 */
const UNESCAPED = String.raw`(?<!(?:^|[^\\])(?:\\\\)*\\)`;

/**
 * Regular expression sources that make a syntax fit on a single line, or go over lines without a
 * blank one, which can start with blockquote markers.
 */
const LINE_SOURCES = {
  single: { space: '[ \\t]+', optionalSpace: '[ \\t]*', lineBreak: '', comment: '.*?' },
  multiple: {
    space: '(?:[ \\t]+(?:\\n[ \\t>]*)?|\\n[ \\t>]*)',
    optionalSpace: '[ \\t]*(?:\\n[ \\t>]*)?',
    lineBreak: '|\\n(?![ \\t>]*\\n)',
    comment: '[^]*?',
  },
};

/**
 * Get the regular expression sources of the destination and the title of a link.
 * @param {typeof LINE_SOURCES.single} lineSources Sources for one or multiple lines.
 * @returns {{ destination: string, title: string }} Sources.
 */
const getLinkSources = ({ lineBreak }) => ({
  destination: String.raw`(?:<(?:\\.|[^<>\\\n])*>|(?:[^()\s]|\([^()\s]*\))+)`,
  title: [
    String.raw`(?:"(?:\\.|[^"\\\n]${lineBreak})*"|'(?:\\.|[^'\\\n]${lineBreak})*'|`,
    String.raw`\((?:\\.|[^()\\\n]${lineBreak})*\))`,
  ].join(''),
});

/**
 * Create a regular expression to match the destination of a link or an image along with its title,
 * a comment, an HTML tag or an autolink, all of them not escaped. On one line, they’re the same as
 * what the editor reads, so a shortcode with a space in it, like `[a]({{< ref "b" >}})`, is not a
 * destination.
 * @param {typeof LINE_SOURCES.single} lineSources Sources for one or multiple lines.
 * @returns {RegExp} Regular expression.
 */
const createLinkOrTagRegex = (lineSources) => {
  const { space, optionalSpace, lineBreak, comment } = lineSources;
  const { destination, title } = getLinkSources(lineSources);

  return new RegExp(
    [
      // The text of the link can be on multiple lines, and have an image or other text in brackets.
      // The nearest opening bracket is looked for first, going backwards. It’s an image if there is
      // an exclamation mark before that
      [
        String.raw`(?<=(?<image>${UNESCAPED}!)?${UNESCAPED}\[`,
        String.raw`(?<text>(?:[^[\]\n]|\n(?![ \t]*\n)|\\[[\]]|\[[^[\]\n]*\])*?))`,
        String.raw`\]\(${optionalSpace}(?<destination>${destination})`,
        String.raw`(?:${space}${title})?${optionalSpace}\)`,
      ].join(''),
      `(?=<)${UNESCAPED}(?:${[
        `<!--${comment}-->`,
        // Open tag, with its attributes
        [
          String.raw`<[a-z][a-z\d-]*(?:${space}[a-z_:][\w.:-]*`,
          String.raw`(?:${optionalSpace}=${optionalSpace}(?:[^\s"'=<>\x60]+|`,
          String.raw`'(?:[^'\n]${lineBreak})*'|"(?:[^"\n]${lineBreak})*"))?)*${optionalSpace}\/?>`,
        ].join(''),
        // Closing tag
        String.raw`<\/[a-z][a-z\d-]*${optionalSpace}>`,
        // Autolink, either a URL or an email address
        String.raw`<[a-z][a-z\d+.-]+:[^\s<>]*>`,
        String.raw`<[^\s<>@]+@[a-z\d.-]+>`,
      ].join('|')})`,
    ].join('|'),
    'gi',
  );
};

const LINK_OR_TAG_REGEX = createLinkOrTagRegex(LINE_SOURCES.single);
const MULTILINE_LINK_OR_TAG_REGEX = createLinkOrTagRegex(LINE_SOURCES.multiple);

/**
 * Regular expression to match a link reference definition, other than a footnote, capturing the
 * label and the destination. It can be in a blockquote or a list item, and have the destination and
 * title on lines of their own.
 * @see https://spec.commonmark.org/0.31.2/#link-reference-definitions
 */
const LINK_DEFINITION_REGEX = (() => {
  const { space, optionalSpace } = LINE_SOURCES.multiple;
  const { title } = getLinkSources(LINE_SOURCES.multiple);

  return new RegExp(
    [
      `(?=\\[)${CONTENT_START_SOURCE}`,
      String.raw`\[((?!\^)(?:[^\\[\]\n]|\\.)+)\]:`,
      String.raw`${optionalSpace}(?<destination><[^<>\n]*>|[^\s<]\S*)`,
      String.raw`(?:${space}${title})?[ \t]*$`,
    ].join(''),
    'gm',
  );
})();

/**
 * Regular expression to match text in brackets, which can be the label of a reference link.
 */
const LABEL_REGEX = /\[((?:[^\\[\]]|\\.)+)\]/g;

/**
 * Find the matches of a regular expression that don’t start in code. The search goes on after the
 * code, so a tag named in a code span isn’t taken for the start of what follows.
 * @param {string} value Value.
 * @param {RegExp} regex Global regular expression.
 * @param {TextRange[]} codeRanges Ranges of the code.
 * @returns {RegExpExecArray[]} Matches.
 */
const findMatchesOutsideCode = (value, regex, codeRanges) => {
  /** @type {RegExpExecArray[]} */
  const matches = [];

  regex.lastIndex = 0;

  let match = regex.exec(value);

  while (match) {
    const { index } = match;
    const [, codeEnd] = codeRanges.find(([start, end]) => index > start && index < end) ?? [];

    if (codeEnd === undefined) {
      matches.push(match);
    } else {
      regex.lastIndex = codeEnd;
    }

    match = regex.exec(value);
  }

  return matches;
};

/**
 * Get the range of a match.
 * @param {RegExpExecArray} match Match.
 * @returns {TextRange} Range.
 */
const getMatchRange = ({ 0: { length }, index }) => [index, index + length];

/**
 * Find the ranges of the matches of a regular expression that don’t start in code.
 * @param {string} value Value.
 * @param {RegExp} regex Global regular expression.
 * @param {TextRange[]} codeRanges Ranges of the code.
 * @returns {TextRange[]} Ranges.
 */
export const findRanges = (value, regex, codeRanges) =>
  findMatchesOutsideCode(value, regex, codeRanges).map(getMatchRange);

/**
 * Normalize the label of a reference link, which is matched regardless of the case and spaces.
 * @param {string} label Label.
 * @returns {string} Normalized label.
 */
const normalizeLabel = (label) => label.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Find the link destinations, HTML tags, comments and autolinks on a single line. The editor
 * doesn’t read an inline component in them, like `@user` in `[User](https://example.com/@user)`.
 * @param {string} value Value.
 * @param {TextRange[]} codeRanges Ranges of the code, where there are none of them.
 * @returns {TextRange[]} Ranges.
 */
export const findLinkAndTagRanges = (value, codeRanges) =>
  findRanges(value, LINK_OR_TAG_REGEX, codeRanges);

/**
 * Find the destinations of the links and images along with their titles, the HTML tags, the
 * comments and the autolinks, all of which can go over lines. The match of a destination starts
 * with the bracket closing the text, and has `text` and `destination` groups, and an `image` one
 * for an image.
 * @param {string} value Value.
 * @param {TextRange[]} codeRanges Ranges of the code, where there are none of them.
 * @returns {RegExpExecArray[]} Matches.
 */
export const findLinkAndTagMatches = (value, codeRanges) =>
  findMatchesOutsideCode(value, MULTILINE_LINK_OR_TAG_REGEX, codeRanges);

/**
 * Find the link reference definitions, other than footnotes.
 * @param {string} value Value.
 * @param {TextRange[]} codeRanges Ranges of the code, where there are none of them.
 * @returns {RegExpExecArray[]} Matches, with the label as the first group and a `destination` one.
 */
export const findLinkDefinitionMatches = (value, codeRanges) =>
  findMatchesOutsideCode(value, LINK_DEFINITION_REGEX, codeRanges);

/**
 * Find the link destinations, HTML tags and comments that can go over lines, and the link reference
 * definitions along with the labels that refer to them. The editor reads an inline component in
 * them, though changing it would break the link or tag.
 * @param {string} value Value.
 * @param {TextRange[]} codeRanges Ranges of the code, where there are none of them.
 * @returns {TextRange[]} Ranges. That of a label starts with the character before it, so a
 * component can’t take the place of the label.
 */
export const findMultilineLinkAndTagRanges = (value, codeRanges) => {
  const definitions = findLinkDefinitionMatches(value, codeRanges);
  const labels = new Set(definitions.map(([, label]) => normalizeLabel(label)));

  const references = labels.size
    ? findMatchesOutsideCode(value, LABEL_REGEX, codeRanges).filter(([, label]) =>
        labels.has(normalizeLabel(label)),
      )
    : [];

  return [
    ...findLinkAndTagMatches(value, codeRanges).map(getMatchRange),
    ...definitions.map(getMatchRange),
    ...references.map(
      ({ 0: { length }, index }) => /** @type {TextRange} */ ([index - 1, index + length]),
    ),
  ];
};
