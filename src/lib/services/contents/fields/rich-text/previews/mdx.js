import { findMdxTokens, getLineIndents } from '@sveltia/ui';

import { parseLiteral } from '$lib/services/contents/fields/rich-text/components/jsx-literals';
import { VOID_ELEMENTS } from '$lib/services/contents/fields/rich-text/previews/blocks';

/**
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 */

/**
 * @typedef {ReturnType<typeof findMdxTokens>['tokens'][number]} MdxToken
 */

/**
 * Escape every ASCII punctuation character in the given text with a character reference, so it’s
 * read as text in both Markdown and HTML.
 * @param {string} text Text.
 * @returns {string} Escaped text.
 */
const escapeText = (text) => text.replace(/[!-/:-@[-`{-~]/g, (char) => `&#${char.charCodeAt(0)};`);
/**
 * Create inline code that’s read the same way in both Markdown and HTML.
 * @param {string} source Source.
 * @returns {string} HTML.
 */
const toInlineCode = (source) => `<code>${escapeText(source.replace(/\s+/g, ' '))}</code>`;

/**
 * Get the text of an expression that’s nothing but a string or a number.
 * @param {string} source Source of the expression, with its braces.
 * @returns {string | undefined} Text on a single line, so it can’t start a block, or `undefined`
 * for any other expression.
 */
const getLiteralText = (source) => {
  const value = parseLiteral(source.slice(1, -1))?.value;

  return typeof value === 'string' || typeof value === 'number'
    ? String(value).replace(/[\n\r]+/g, ' ')
    : undefined;
};

/**
 * Convert a JSX tag of an HTML element to HTML. An attribute with a literal is kept, but not one
 * with any other expression, whose value is unknown. Comments are removed.
 * @param {string} source Source of the tag.
 * @param {MdxToken} token Token of the tag.
 * @returns {string} HTML tag, along with the closing one if the element is self-closing.
 */
const toHTMLTag = (source, { name, kind }) => {
  let result = '';
  let index = 0;

  [...source.matchAll(/"[^"]*"|'[^']*'|\/\*[^]*?\*\/|\/\/.*|\{/g)].forEach(
    ({ 0: match, index: start }) => {
      // Skip a string and a match within an expression
      if (start < index || /^["']/.test(match)) {
        return;
      }

      if (match !== '{') {
        result += source.slice(index, start);
        index = start + match.length;

        return;
      }

      // The markers of a blockquote can make an expression over lines unreadable here
      const end = start + (findMdxTokens(source.slice(start)).tokens[0]?.end ?? source.length);
      const literal = getLiteralText(source.slice(start, end));

      result += source.slice(index, start);
      index = end;

      if (result.endsWith('=') && literal !== undefined) {
        result += `"${escapeText(literal)}"`;
      } else {
        result = result.replace(/\s+[^\s=]+\s*=\s*$/, '');
      }
    },
  );

  result += source.slice(index) || '>';
  result = result.replace(/(\s)className(?=\s*=)/, '$1class');

  return kind === 'self-closing' && !VOID_ELEMENTS.has(/** @type {string} */ (name))
    ? `${result.replace(/\s*\/\s*>$/, '>')}</${name}>`
    : result;
};

/**
 * Get the Markdown to show in place of the given MDX syntax.
 * @param {string} markdown Markdown the syntax is in.
 * @param {MdxToken} token Token.
 * @returns {string} Markdown.
 */
const replaceToken = (markdown, token) => {
  const { type, start, end, name, kind } = token;
  const source = markdown.slice(start, end);

  if (type === 'expression') {
    const literal = getLiteralText(source);

    if (literal !== undefined) {
      return escapeText(literal);
    }

    // `{#id}` is a heading ID in Docusaurus
    return source.startsWith('{#') ? '' : toInlineCode(source);
  }

  if (type !== 'tag') {
    return '';
  }

  // The name of a component starts with an uppercase letter or has a dot, while a fragment has none
  if (!name || /^[^a-z]|\./.test(name)) {
    return kind === 'self-closing' ? toInlineCode(`<${name} />`) : '';
  }

  const tag = toHTMLTag(source, token);
  const lineStart = markdown.lastIndexOf('\n', start - 1) + 1;

  const isAlone =
    !markdown.slice(lineStart, start).trim() && /^[ \t]*(?:\n|$)/.test(markdown.slice(end));

  // Unlike in Markdown, the content of an HTML element on lines of its own is read as Markdown
  return isAlone ? `\n${tag}\n` : tag;
};

/**
 * Find the indentation of the lines within JSX elements, which doesn’t make an indented code block
 * in MDX, unlike in Markdown. The indentation in a list item is left as is.
 * @param {string} markdown Markdown.
 * @param {MdxToken[]} tokens MDX syntax in the Markdown.
 * @returns {TextRange[]} Ranges of the indentation.
 */
const findElementIndents = (markdown, tokens) => {
  /** @type {TextRange[]} */
  const ranges = [];
  /**
   * Indentation to be removed within each open element.
   * @type {number[]}
   */
  const indents = [];
  /** Indentation removed from the first line of the current list, and so from the others. */
  let listIndent = 0;
  let tokenIndex = 0;
  let lineStart = 0;
  const lines = markdown.split('\n');
  const lineIndents = getLineIndents(lines);

  lines.forEach((line, index) => {
    const { indent, listColumn } = lineIndents[index];
    const isInListItem = indent >= listColumn;
    const lineEnd = lineStart + line.length;
    // Number of characters, where a tab counts as one
    const indentLength = line.length - line.trimStart().length;
    const elementIndent = Math.min(isInListItem ? listIndent : (indents.at(-1) ?? 0), indentLength);

    if (elementIndent) {
      ranges.push([lineStart, lineStart + elementIndent]);
    }

    if (line.trim() && !isInListItem) {
      listIndent = elementIndent;
    }

    while (tokens[tokenIndex]?.start <= lineEnd) {
      const { kind } = tokens[tokenIndex];

      if (kind === 'open') {
        indents.push(isInListItem ? 0 : indentLength + 2);
      } else if (kind === 'close') {
        indents.pop();
      }

      tokenIndex += 1;
    }

    lineStart = lineEnd + 1;
  });

  return ranges;
};

/**
 * Convert MDX to Markdown for the preview, which can’t run any code or render the components of the
 * site: `import` and `export` statements and comments are removed, along with the tags around the
 * content of a component, which is kept, while an expression and a component without content are
 * shown as code.
 * @param {string} markdown MDX.
 * @param {TextRange[]} [excludedRanges] Ranges left as is, like the source of an editor component,
 * which has its own preview.
 * @returns {string} Markdown.
 */
export const convertMdxToMarkdown = (markdown, excludedRanges = []) => {
  const { tokens } = findMdxTokens(markdown);

  /**
   * Check if the given range is outside the excluded ones.
   * @param {number} start Start index.
   * @param {number} end End index.
   * @returns {boolean} Result.
   */
  const isIncluded = (start, end) =>
    !excludedRanges.some(([rangeStart, rangeEnd]) => start < rangeEnd && end > rangeStart);

  const targets = tokens.filter(({ start, end }) => isIncluded(start, end));

  const edits = [
    ...findElementIndents(markdown, targets)
      // The indentation can be within an expression that spans lines
      .filter(
        ([start, end]) =>
          isIncluded(start, end) &&
          !targets.some((token) => start < token.end && end > token.start),
      )
      .map(([start, end]) => ({ start, end, text: '' })),
    ...targets.map((token) => ({
      start: token.start,
      end: token.end,
      text: replaceToken(markdown, token),
    })),
  ].sort((a, b) => a.start - b.start);

  let result = '';
  let index = 0;

  edits.forEach(({ start, end, text }) => {
    result += markdown.slice(index, start);

    // A `<` right before the syntax is text, but would start a tag along with what comes after the
    // syntax once that’s removed or replaced, like `<{/**/}img onerror=…>`. The preview may not be
    // sanitized, and the value can come from a URL; see `sanitizeDynamicValue()`
    if (result.endsWith('<')) {
      result = result.replace(/(?<!\\)((?:\\\\)*)\\?<$/, '$1&lt;');
    }

    result += text;
    index = end;
  });

  return result + markdown.slice(index);
};
