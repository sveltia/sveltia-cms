import { lexer, walkTokens } from 'marked';

import {
  getRichTextMediaSources,
  updateRichTextMediaURLs,
} from '$lib/services/contents/fields/rich-text/previews/media-sources';

/**
 * @import { Token, Tokens } from 'marked';
 * @import { RichTextValueFormat } from '$lib/types/public';
 */

/**
 * Regular expression to match an HTML comment, up to the end of the text if it’s never closed, the
 * way the browser reads it.
 */
const HTML_COMMENT_REGEX = /<!--[\s\S]*?(?:-->|$)/g;
/**
 * Regular expression to match an MDX comment. It’s only run on a text ending with the end of one,
 * so there’s always a match to find, which keeps it linear on untrusted Markdown.
 */
const MDX_COMMENT_REGEX = /\{\s*\/\*[\s\S]*?\*\//g;
/**
 * Types of the Marked tokens whose content is in other tokens, but not in their `tokens` property.
 */
const CONTAINER_TOKEN_TYPES = ['list', 'table'];

/**
 * Get the parts of a Markdown body whose media aren’t displayed: the code blocks, the code spans,
 * the comments, either in HTML or MDX, the link reference definitions, which are also written as
 * comments, as in `[//]: # "…"`, and the titles and alternative texts. An indented code block isn’t
 * one of them, as neither the rich text editor nor MDX has it, and an indented line can also be
 * within a JSX element. An HTML comment started after a tag, as in `<div><!--`, can hold Markdown
 * blocks, so those are looked for in the text of all the tokens put together. Marked doesn’t know
 * MDX comments, and can take their asterisks for emphasis, so those are looked for in the body
 * itself, without the code.
 * @param {string} value Markdown body.
 * @returns {string[]} Parts of the body.
 */
const getHiddenParts = (value) => {
  /** @type {string[]} */
  const parts = [];
  let text = '';
  // Marked turns every line break into LF, so do the same to find the text of the tokens
  let body = value.replace(/\r\n?/g, '\n');
  let previousRaw = '';

  walkTokens(lexer(body), (token) => {
    const { type, raw, title, tokens, codeBlockStyle } = /** @type {Tokens.Generic} */ (token);

    if (
      type === 'codespan' ||
      type === 'def' ||
      (type === 'code' && codeBlockStyle !== 'indented')
    ) {
      parts.push(raw);
      body = body.replace(raw, () => '');
    } else if (type === 'html') {
      text += raw;
    } else if (type === 'image' || (!tokens && !CONTAINER_TOKEN_TYPES.includes(type))) {
      // An unclosed `<!--` within a paragraph is text, so it doesn’t start a comment
      text += raw.replaceAll('<!--', '');
    }

    // An escaped image, like `\![](a.png)`, is an exclamation mark followed by a link
    if (type === 'link' && previousRaw === '\\!') {
      parts.push(`!${raw}`);
    }

    previousRaw = raw;

    // The title of a link or an image
    if (title && type !== 'def') {
      parts.push(title);
    }

    // The alternative text of an image can hold another image, whose own text is all that’s used
    if (type === 'image') {
      parts.push(
        .../** @type {Token[]} */ (tokens).filter((t) => t.type === 'image').map((t) => t.raw),
      );
    }
  });

  return [
    ...parts,
    ...(text.match(HTML_COMMENT_REGEX) ?? []),
    ...(body.slice(0, body.lastIndexOf('*/') + 2).match(MDX_COMMENT_REGEX) ?? []),
  ];
};

/**
 * Count the media URLs in a Markdown body.
 * @param {string} value Markdown body.
 * @returns {Map<string, number>} Number of times each URL is found.
 */
const countMediaURLs = (value) => {
  /** @type {Map<string, number>} */
  const counts = new Map();

  updateRichTextMediaURLs(value, 'markdown', (url) => {
    counts.set(url, (counts.get(url) ?? 0) + 1);

    return undefined;
  });

  return counts;
};

/**
 * Get the media URLs in a Markdown or RichText field value that are displayed, leaving out those
 * only found in a comment, code or the like. What counts as a media URL is the same as elsewhere in
 * the CMS, rather than what Marked takes for an image, as the editor accepts sources Marked
 * doesn’t, e.g. one with an unencoded space. So a URL is left out when it’s found no more times in
 * the whole body than in the parts that aren’t displayed.
 *
 * This can’t tell everything the user won’t see, e.g. an image hidden with a style.
 * @param {string} value Field value.
 * @param {RichTextValueFormat} format Value format, as returned by `getValueFormat()`.
 * @returns {Set<string>} URLs.
 */
export const getDisplayedMediaURLs = (value, format) => {
  // HTML is parsed, so nothing in a comment is taken for a media element in the first place
  if (format === 'html') {
    return new Set(getRichTextMediaSources(value, format));
  }

  const counts = countMediaURLs(value);

  if (!counts.size) {
    return new Set();
  }

  getHiddenParts(value).forEach((part) => {
    countMediaURLs(part).forEach((count, url) => {
      // A part is taken from the body, so its URLs have been counted
      counts.set(url, /** @type {number} */ (counts.get(url)) - count);
    });
  });

  return new Set([...counts].filter(([, count]) => count > 0).map(([url]) => url));
};
