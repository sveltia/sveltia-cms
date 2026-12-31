import { Marked } from 'marked';
import { parseEntities } from 'parse-entities';

import { getOrCreateBounded } from '$lib/services/utils/cache';
import { sanitizeHTML } from '$lib/services/utils/sanitize';
import { decodeNumericCharacterReferences } from '$lib/services/utils/string';

/**
 * Remove some inline Markdown syntax from the given string. This covers bold, italic, strikethrough
 * and code. This function does not remove single characters like the `_` prefix in `_redirects`.
 * Then decode the numeric character references, like the `&#12399;` (`は`) the rich text editor
 * writes next to emphasis in `これ&#12399;**「大事なこと」**`, after the syntax is removed, so a
 * reference to `*` isn’t taken for syntax.
 * @param {string} str Original string.
 * @returns {string} Modified string.
 */
export const removeMarkdownSyntax = (str) => {
  let result = str;
  let changed = true;

  // Keep processing until no more changes are made to handle nested cases
  while (changed) {
    const before = result;

    // Process from innermost to outermost by trying single character patterns first
    result = result.replaceAll(/([_*`~])([^_*`~]+)\1/g, '$2');

    // Then handle multi-character patterns (like ** or __ or ~~). The delimiter is capped at three
    // characters: with an unbounded run, a long stretch of mixed delimiters without a closing run,
    // e.g. `*_*_*_…`, tries every run length against the rest of the string, which takes minutes
    // on a title of a few dozen kilobytes. A longer run, e.g. `****`, is removed over several
    // passes of the loop instead.
    result = result.replaceAll(/([_*`~]{2,3})(.+?)\1/g, '$2');

    changed = result !== before;
  }

  return decodeNumericCharacterReferences(result);
};

/**
 * Private Markdown parser for {@link stripMarkdown}, which is unaffected by the extensions a site
 * adds to the shared `window.marked` instance, e.g. an async one that makes `parse()` return a
 * `Promise`.
 */
const markdownParser = new Marked();

/**
 * Line breaks, thematic breaks and the end tags of block elements, which separate words without any
 * whitespace in HTML, e.g. `<p>First</p><p>Second</p>`.
 */
const HTML_BLOCK_BOUNDARY_REGEX = new RegExp(
  '<(?:br|hr)\\b[^>]*>|</(?:address|article|aside|blockquote|caption|dd|details|div|dl|dt|' +
    'figcaption|figure|footer|h[1-6]|header|li|main|nav|ol|p|pre|section|summary|table|tbody|td|' +
    'tfoot|th|thead|tr|ul)\\s*>',
  'gi',
);

/**
 * Cache of {@link stripMarkdown} results, keyed by the original string. A Compute field is resolved
 * again when any field of the entry changes, e.g. on every keystroke in the title, while the
 * Markdown it’s computed from mostly stays the same and is slow to parse once it runs to several
 * kilobytes. It’s large enough to hold the Rich Text values of a long List field, whose summaries
 * are read in order, which would otherwise evict each value before it’s read again.
 * @type {Map<string, string>}
 */
const plainTextCache = new Map();

/**
 * Convert the given Markdown or HTML string to plain text by removing the Markdown syntax and HTML
 * tags, e.g. to show a Rich Text field value in a summary. Line breaks are collapsed into spaces.
 * Character references are decoded, so the result can contain markup, e.g. `&lt;img&gt;` becomes
 * `<img>`: it’s only safe as text, never with Svelte’s `@html` tag or `innerHTML`.
 * @param {string} str Original string.
 * @returns {string} Plain text.
 */
export const stripMarkdown = (str) =>
  getOrCreateBounded(
    plainTextCache,
    str,
    () => {
      const html = /** @type {string} */ (markdownParser.parse(str)).replaceAll(
        HTML_BLOCK_BOUNDARY_REGEX,
        '$& ',
      );

      return parseEntities(sanitizeHTML(html, { ALLOWED_TAGS: [] }))
        .replaceAll(/\s+/g, ' ')
        .trim();
    },
    100,
  );
