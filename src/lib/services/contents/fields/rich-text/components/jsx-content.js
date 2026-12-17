/**
 * Reading the content between the tags of a block JSX element.
 */

import { findMdxTokens } from '@sveltia/ui';

/**
 * Remove the blank lines around the content of a block element, and the indentation all of its
 * lines have.
 * @param {string} content Content between the tags.
 * @returns {string} Content.
 */
const dedent = (content) => {
  const lines = content
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd()
    .split('\n');

  const indent = Math.min(
    ...lines.filter((line) => line.trim()).map((line) => line.search(/[^ \t]/)),
  );

  return indent > 0 && Number.isFinite(indent)
    ? lines.map((line) => line.slice(indent)).join('\n')
    : lines.join('\n');
};

/**
 * Check if any of the MDX syntax in the given content has a string over lines.
 * @param {string} content Content between the tags.
 * @returns {boolean} Result.
 */
const hasMultilineString = (content) =>
  findMdxTokens(content).tokens.some(({ start, end }) =>
    (content.slice(start, end).match(/"[^"]*"|'[^']*'|`[^`]*`/g) ?? []).some((string) =>
      string.includes('\n'),
    ),
  );

/**
 * Get the number of quotes the given line is in.
 * @param {string} line Line.
 * @returns {number} Number of markers.
 */
const getQuoteDepth = (line) => line.replace(/[^ \t>].*$/, '').replace(/[ \t]/g, '').length;

/**
 * Check if any fenced code block in the given lines starts in a quote that has ended before
 * the code does.
 * @param {string[]} lines Lines.
 * @returns {boolean} Result.
 */
const hasBrokenCodeBlock = (lines) => {
  /** @type {{ fence: string, depth: number } | undefined} */
  let codeBlock;

  return lines.some((line) => {
    const depth = getQuoteDepth(line);

    const [, fence, info] =
      line.match(/^[ \t>]*(?:(?:[-+*]|\d+[.)])[ \t]+)*(`{3,}|~{3,})(.*)$/) ?? [];

    if (!codeBlock) {
      codeBlock = fence ? { fence, depth } : undefined;

      return false;
    }

    if (depth < codeBlock.depth) {
      return true;
    }

    if (fence?.startsWith(codeBlock.fence) && !info.trim()) {
      codeBlock = undefined;
    }

    return false;
  });
};

/**
 * Check if any of the MDX syntax in the given content is broken by the block it’s in: one over
 * lines that starts in a quote or a heading that only takes up the first line, one with a pipe
 * that splits a table cell, or one that can’t be read.
 * @param {string} content Content.
 * @returns {boolean} Result.
 */
const hasBrokenSyntax = (content) => {
  const { tokens, errorIndex } = findMdxTokens(content);

  return (
    errorIndex !== undefined ||
    tokens.some(({ start, end }) => {
      const prefix = content.slice(content.lastIndexOf('\n', start - 1) + 1, start);
      const source = content.slice(start, end);
      const [, ...otherLines] = source.split('\n');

      return (
        otherLines.some((line) => getQuoteDepth(line) < getQuoteDepth(prefix)) ||
        (!!otherLines.length && /^[ \t>]*(?:(?:[-+*]|\d+[.)])[ \t]+)*#{1,6}[ \t]/.test(prefix)) ||
        (/^[ \t>]*\|/.test(prefix) && /(?<!\\)\|/.test(source))
      );
    })
  );
};

/**
 * Read the content between the tags of a block element. The editor hands over the source of an
 * element without some of the markers and escapes of the quotes and tables in it, and with
 * underlined headings converted. The content can’t be restored if any syntax depends on them.
 * @param {string} content Content.
 * @returns {string | undefined} Markdown, or `undefined` if it’s not the same as the content.
 */
export const readContent = (content) => {
  const children = dedent(content);

  return (!content.includes(children) && hasMultilineString(content)) ||
    hasBrokenCodeBlock(content.split('\n')) ||
    hasBrokenSyntax(content)
    ? undefined
    : children;
};
