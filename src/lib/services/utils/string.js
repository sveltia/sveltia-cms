import { isHttpURL as isHttpURLString } from '@sveltia/utils/string';
import { sanitize } from 'isomorphic-dompurify';
import { parseInline } from 'marked';

/**
 * Check if a value is a non-empty string.
 * @param {any} value Value to check.
 * @returns {value is string} Whether the value is a non-empty string.
 */
export const isNonEmptyString = (value) => typeof value === 'string' && !!value.trim();

/**
 * Check if a value is a string holding an absolute HTTP or HTTPS URL, ignoring surrounding
 * whitespace. Another scheme is refused, so `localhost:8080/api`, which parses as a URL with the
 * `localhost:` scheme, isn’t taken for one.
 * @param {any} value Value to check.
 * @returns {boolean} Result.
 */
export const isHttpURL = (value) => typeof value === 'string' && isHttpURLString(value.trim());

/**
 * Escape a string for safe use as an HTML attribute value inside double quotes. Bare `&` characters
 * are encoded as `&amp;`, but pre-existing HTML entities (e.g. `&amp;`, `&quot;`) are left
 * untouched to avoid double-encoding.
 * @param {string} str Raw string.
 * @returns {string} Escaped string.
 */
export const escapeAttr = (str) =>
  str.replace(/&(?![a-zA-Z0-9#]+;)/g, '&amp;').replaceAll('"', '&quot;');

/**
 * Characters that have to be escaped for plain text to be read as such within HTML.
 * @type {Record<string, string>}
 */
const HTML_ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

/**
 * Escape plain text so that it’s read as text rather than markup within HTML, e.g. a literal `<b>`
 * or `&amp;`, for example by a translator taking HTML.
 * @param {string} text Plain text.
 * @returns {string} Escaped text.
 */
export const escapeHTML = (text) => text.replace(/[&<>]/g, (char) => HTML_ESCAPE_MAP[char]);

/**
 * Sanitization options for anchor tag links.
 */
export const LINK_SANITIZE_OPTIONS = {
  ALLOWED_TAGS: ['a'],
  ALLOWED_ATTR: ['href', 'target', 'rel'],
};

/**
 * Replace `<a>` tag in a localization string, and sanitize the result.
 * @param {string} str Localized string containing `<a>` tag.
 * @param {string} href URL to set as the `href` attribute of the `<a>` tag.
 * @returns {string} Linked and sanitized HTML string.
 */
export const makeLink = (str, href) =>
  sanitize(
    str.replace('<a>', `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">`),
    LINK_SANITIZE_OPTIONS,
  );

/**
 * Parse the given string as inline Markdown and sanitize the result to only allow certain tags.
 * @param {string} str Original string.
 * @param {object} [options] Options.
 * @param {string[]} [options.allowedTags] Allowed HTML tags. Defaults to the basic inline
 * formatting tags and links.
 * @param {string[]} [options.allowedAttr] Allowed HTML attributes. Defaults to `href`.
 * @returns {string} Sanitized HTML string.
 */
export const sanitizeInlineMarkdown = (
  str,
  { allowedTags = ['strong', 'em', 'del', 'code', 'a'], allowedAttr = ['href'] } = {},
) =>
  sanitize(/** @type {string} */ (parseInline(str)), {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: allowedAttr,
  });

/**
 * Parse the given help text from the configuration, such as a field’s `hint`, as inline Markdown
 * and sanitize the result to only allow certain tags. A literal `\n` is turned into a line break.
 * @param {string} str Original string.
 * @returns {string} Sanitized HTML string.
 */
export const sanitizeHelpText = (str) =>
  sanitizeInlineMarkdown(str.replaceAll('\\n', '<br>'), {
    allowedTags: ['strong', 'em', 'del', 'code', 'a', 'br'],
  });

/**
 * Regular expression to match a decimal or hexadecimal numeric character reference, as CommonMark
 * reads one.
 * @see https://spec.commonmark.org/0.31.2/#decimal-numeric-character
 * @see https://spec.commonmark.org/0.31.2/#hexadecimal-numeric-character
 */
const NUMERIC_CHARACTER_REFERENCE_REGEX = /&#(?:(\d{1,7})|[Xx]([\dA-Fa-f]{1,6}));/g;

/**
 * Decode the numeric character references in the given string, like `&#12399;` and `&#x306F;`,
 * which the rich text editor writes in Markdown for a character next to a delimiter run, so the
 * run can open or close emphasis, as in `これ&#12399;**「大事なこと」**&#12391;す。`. A reference to
 * U+0000, a surrogate or a code point beyond U+10FFFF becomes U+FFFD, as CommonMark reads it. A
 * named reference is left as is.
 * @param {string} str Original string.
 * @returns {string} Decoded string.
 * @see https://github.com/sveltia/sveltia-cms/issues/1244
 */
export const decodeNumericCharacterReferences = (str) =>
  str.includes('&#')
    ? str.replace(NUMERIC_CHARACTER_REFERENCE_REGEX, (_match, dec, hex) => {
        const codePoint = dec ? Number(dec) : Number.parseInt(hex, 16);

        return codePoint === 0 ||
          codePoint > 0x10ffff ||
          (codePoint >= 0xd800 && codePoint <= 0xdfff)
          ? '\uFFFD'
          : String.fromCodePoint(codePoint);
      })
    : str;

/**
 * Get a value as text in a single line. A title like `1984` is a number in a hand-written file.
 * @param {any} value Value.
 * @returns {string} Text, or an empty string if the value can’t be shown as text.
 */
export const getPlainText = (value) =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).replace(/\s+/g, ' ').trim()
    : '';
