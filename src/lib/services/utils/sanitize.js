import { sanitize } from 'isomorphic-dompurify';

/**
 * Wrappers of DOMPurify that never throw. Use these instead of DOMPurify itself, as the content
 * can be written by other users. In Firefox and WebKit, DOMPurify throws if the HTML starts with
 * whitespace and has elements named `body`, e.g. ` <img name="body"><img name="body">`, because
 * they’re returned as the `body` of the document it creates. An uncaught error would break the page
 * showing the content.
 */

/**
 * Sanitization options to keep only text and links.
 */
const LINK_SANITIZE_OPTIONS = {
  ALLOWED_TAGS: ['a'],
  ALLOWED_ATTR: ['href', 'target', 'rel'],
};

/**
 * Sanitize HTML with DOMPurify, reporting an error instead of throwing it.
 * @param {string} html HTML.
 * @param {object} options DOMPurify options.
 * @returns {any} Return value of DOMPurify, or `null` if the HTML can’t be sanitized.
 */
const trySanitize = (html, options) => {
  try {
    return sanitize(html, options);
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return null;
  }
};

/**
 * Sanitize HTML with DOMPurify, returning the result as a DOM element.
 * @param {string} html HTML.
 * @param {object} [options] DOMPurify options.
 * @returns {HTMLElement | null} Body element holding the sanitized content, or `null` if there is
 * none, because a `<frameset>` in the HTML has taken its place or the HTML can’t be sanitized.
 */
export const sanitizeToBody = (html, options = {}) =>
  trySanitize(html, { ...options, RETURN_DOM: true });

/**
 * Sanitize HTML with DOMPurify, returning the result as a string.
 * @param {string} html HTML.
 * @param {object} [options] DOMPurify options.
 * @returns {string} Sanitized HTML, or an empty string if the HTML can’t be sanitized.
 */
export const sanitizeHTML = (html, options = {}) => trySanitize(html, options) ?? '';

/**
 * Sanitize HTML that can only have text and links, such as an attribution or a localized string.
 * @param {string} html HTML.
 * @returns {string} Sanitized HTML, or an empty string if the HTML can’t be sanitized.
 */
export const sanitizeLinkHTML = (html) => sanitizeHTML(html, LINK_SANITIZE_OPTIONS);
