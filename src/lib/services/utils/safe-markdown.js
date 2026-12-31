import { sanitize } from 'isomorphic-dompurify';
import { Marked } from 'marked';

import { getOrCreateBounded } from '$lib/services/utils/cache';

/**
 * Elements the rendered Markdown can have: what GitHub-flavoured Markdown produces, short of raw
 * HTML.
 */
const ALLOWED_TAGS = [
  'a',
  'blockquote',
  'br',
  'code',
  'del',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'img',
  'input',
  'li',
  'ol',
  'p',
  'pre',
  'strong',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'ul',
];

/**
 * Attributes those elements can have. A task list item’s check box is shown, never used.
 */
const ALLOWED_ATTR = ['alt', 'checked', 'disabled', 'href', 'src', 'start', 'title', 'type'];
/**
 * Private Markdown parser for text written by users or AI models, such as comments and AI replies,
 * which is unaffected by the extensions a site adds to the shared `window.marked` instance, e.g. a
 * renderer that outputs other HTML, or an async one that makes `parse()` return a `Promise`.
 */
const markdownParser = new Marked({ gfm: true, breaks: true, async: false });
/**
 * Maximum number of rendered texts to keep in {@link renderedBodies}.
 */
const MAX_CACHED_BODIES = 200;
/**
 * Rendered texts by Markdown, the least recently used evicted first, so a conversation loaded
 * again, e.g. whenever another user changes a comment on it, doesn’t render every text again.
 * @type {Map<string, string>}
 */
const renderedBodies = new Map();
/**
 * Check whether a URL is a web address that names its host. One without the slashes, like
 * `https:page`, is relative in a browser if the CMS is served with the same scheme.
 * @param {string} url URL.
 * @returns {boolean} Result.
 */
const isAbsoluteWebURL = (url) => /^\s*https?:\/\//i.test(url) && URL.canParse(url);

/**
 * Render Markdown written by someone else, or by an AI model, as HTML that’s safe to show: anything
 * that could run script, style the page, submit a form or load something from elsewhere is dropped.
 * Links open in a new tab, as such a text usually points away from the CMS, e.g. to a deploy
 * preview.
 * @param {string} markdown Markdown.
 * @returns {string} HTML.
 */
const renderBody = (markdown) => {
  const html = /** @type {string} */ (markdownParser.parse(markdown));

  const body = /** @type {HTMLElement | null} */ (
    /** @type {unknown} */ (sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, RETURN_DOM: true }))
  );

  // There’s no body if a `<frameset>` in the text has taken its place
  if (!body) {
    return '';
  }

  // A relative URL would open the CMS itself, with parameters of the author’s choice, so only the
  // text of such a link is kept
  body.querySelectorAll('a').forEach((link) => {
    const href = link.getAttribute('href') ?? '';

    if (!isAbsoluteWebURL(href) && URL.parse(href)?.protocol !== 'mailto:') {
      link.replaceWith(...link.childNodes);

      return;
    }

    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  });

  // Only a task list item’s check box is kept: an image button would load a remote image too
  body.querySelectorAll('input').forEach((input) => {
    if (input.type === 'checkbox') {
      input.disabled = true;
    } else {
      input.remove();
    }
  });

  // A remote image would tell its author who has read the text, and when, or carry data from the
  // entry in its URL if an AI model was talked into it, so it’s shown as a link to follow instead.
  // An image in a data URL loads nothing, and is kept; a relative URL has nothing to point to in
  // the CMS, and is dropped.
  body.querySelectorAll('img').forEach((image) => {
    const src = image.getAttribute('src') ?? '';

    if (URL.parse(src)?.protocol === 'data:') {
      return;
    }

    if (isAbsoluteWebURL(src)) {
      const link = Object.assign(image.ownerDocument.createElement('a'), {
        href: src,
        target: '_blank',
        rel: 'noopener noreferrer',
        textContent: image.alt || src,
      });

      image.replaceWith(link);
    } else {
      image.remove();
    }
  });

  return body.innerHTML;
};

/**
 * Render Markdown that is about to change, e.g. an answer of an AI model still being received, so
 * the result isn’t worth keeping. See {@link renderSafeMarkdown}.
 * @param {string} markdown Markdown.
 * @returns {string} HTML.
 */
export const renderPartialMarkdown = (markdown) => renderBody(markdown);

/**
 * Render Markdown as HTML that’s safe to show, reusing the result for the same
 * Markdown; see {@link renderBody}.
 * @param {string} markdown Markdown.
 * @returns {string} HTML.
 */
export const renderSafeMarkdown = (markdown) =>
  getOrCreateBounded(renderedBodies, markdown, () => renderBody(markdown), MAX_CACHED_BODIES);
