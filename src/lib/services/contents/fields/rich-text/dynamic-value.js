import { getPathInfo } from '@sveltia/utils/file';
import { stripTags } from '@sveltia/utils/string';

import { customFileFormatRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config';
import { hasUnsafeScheme } from '$lib/services/contents/fields/rich-text/link-safety';

/**
 * @import { Field, FieldKeyPath, MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * Escape every `<` that would start a tag, comment or declaration in Markdown, HTML or MDX: one
 * followed by a letter, `/`, `!` or `?`, or by `_` or `$`, which the name of a component can start
 * with. The characters the rich text editor uses as placeholders while importing the content are
 * removed first, as they could hide a tag that comes back once the content is edited, e.g. one
 * right after the `<`: the noncharacters U+FDD0–U+FDEF since Sveltia UI 0.104, and the private use
 * characters in earlier versions.
 * @param {string} str Original string.
 * @returns {string} Escaped string.
 */
const escapeTagOpenings = (str) =>
  str
    .replaceAll(/[\uE000-\uF8FF\uFDD0-\uFDEF]/g, '')
    .replaceAll(/<(?=[!/?_$\p{ID_Start}])/gu, '&lt;');

/**
 * Turn template code, like Liquid, Hugo, Jinja or Nunjucks, as well as kramdown attribute lists and
 * extensions, like `{: onclick="…"}`, into text, by writing each `{` that could open one as a
 * character reference. A site generator would run it, which could write any HTML. A backslash
 * wouldn’t do, as one already before the brace would undo the escape.
 * @param {string} str Original string.
 * @returns {string} Escaped string.
 */
const escapeTemplateOpenings = (str) =>
  str
    // The `<` of a Hugo shortcode, so it’s written the same with and without a space after it
    .replaceAll('{{<', '{{&lt;')
    .replaceAll(/\{(?=[{%#:])/g, '&#123;');

/**
 * The start of each inline link or image, `](`, and of each link reference definition, `]:`,
 * capturing what comes before the destination and the destination itself, up to a character that a
 * scheme can’t have. A line of the destination can start with the `>` of a block quote, and the `<`
 * around it may have been escaped. A `]` ends the destination, so the time is linear.
 */
const DESTINATION_REGEX = /\]([(:])([\s>]*(?:<|&lt;)?)([^\])>]*)/g;

/**
 * Check if a link destination has an unsafe scheme.
 * @param {string} destination Destination, which may be followed by a title or other text.
 * @returns {boolean} Result.
 */
const isUnsafeDestination = (destination) => {
  const text = destination.trim();
  const [url] = text.split(/\s/);

  return (
    hasUnsafeScheme(url) ||
    // Some Markdown parsers allow whitespace within a destination. Named references are left out
    // here, as one in a title doesn’t matter
    hasUnsafeScheme(text.replace(/&(?=[a-z])/gi, ''))
  );
};

/**
 * Turn each Markdown link, image and link reference definition with an unsafe destination into
 * text, by writing the `(` or `:` before the destination as a character reference.
 * @param {string} str Original string.
 * @returns {string} Escaped string.
 */
const escapeUnsafeDestinations = (str) =>
  str.replaceAll(DESTINATION_REGEX, (match, separator, prefix, destination) =>
    isUnsafeDestination(destination)
      ? `]&#${separator.charCodeAt(0)};${prefix}${destination}`
      : match,
  );

/**
 * Make the syntax of MDX inert: the braces, which hold JavaScript expressions, the `import` and
 * `export` that start a statement, and each `<` that would be read as JSX.
 * @param {string} str Original string.
 * @returns {string} Escaped string.
 */
const escapeMdxSyntax = (str) =>
  str
    // A statement starts at the very beginning of a line, after any byte order mark
    .replaceAll(
      /^(\uFEFF?)(?=(?:import|export)(?:[\s{*"'/]|$))([ie])/gm,
      (_match, bom, letter) => `${bom}&#${letter.charCodeAt(0)};`,
    )
    // A `<` that’s not a tag, like `<>` or `<3`, is read as JSX all the same, unless there is text
    // after a space on the same line
    .replaceAll(/<(?![ \t]+[^\s|])/g, '&lt;')
    .replaceAll(/[{}]/g, (brace) => `&#${brace.charCodeAt(0)};`);

/**
 * Get the files that the configured collections write, with what tells whether their body is MDX.
 * @returns {{ fields: Field[] | undefined, extension: string | undefined, bodyKey: string }[]}
 * Fields, file extension and body field name of each.
 */
const getBodyFiles = () => {
  const { collections = [], singletons = [] } = cmsConfig.current ?? {};

  return [...collections, { files: singletons }].flatMap((/** @type {any} */ collection) => {
    const { files, index_file: indexFile, body_field: bodyField } = collection;

    /**
     * Describe a file.
     * @param {any} options Options of the file, which can be the collection itself.
     * @param {string} [path] File path, if it’s given rather than made from the options.
     * @returns {{ fields: Field[] | undefined, extension: string | undefined, bodyKey: string }}
     * Description.
     */
    const describe = ({ fields, format, extension, body_field: body = bodyField }, path) => ({
      fields,
      extension: path
        ? getPathInfo(path).extension
        : (customFileFormatRegistry.get(format)?.extension ?? extension),
      bodyKey: body?.key ?? 'body',
    });

    if (files) {
      return files.map((/** @type {any} */ file) => describe(file, file.file));
    }

    const entries = describe(collection, collection.file);

    // An index file can have an extension and fields of its own
    if (typeof indexFile !== 'object') {
      return [entries];
    }

    const { fields = collection.fields, format, extension } = indexFile;
    const own = format || extension ? { format, extension } : collection;

    return [entries, describe({ ...own, fields, body_field: bodyField })];
  });
};

/**
 * Check if the value of a field is read as MDX: the field has the `mdx` format, or it’s the body of
 * a `.mdx` file, which the site builds as MDX whatever the format of the field. The draft isn’t
 * known here, so the file is looked up with the field configuration. If that’s a copy, e.g. one
 * with a localized default, any `.mdx` file with a body field of the same name counts.
 * @param {MarkdownField | RichTextField} fieldConfig Field configuration.
 * @param {FieldKeyPath} keyPath Field key path.
 * @returns {boolean} Result.
 */
export const isMdxField = (fieldConfig, keyPath) => {
  if (
    fieldConfig.widget === 'richtext' &&
    (fieldConfig.format ?? cmsConfig.current?.field_defaults?.richtext?.format) === 'mdx'
  ) {
    return true;
  }

  const files = getBodyFiles();
  const holders = files.filter(({ fields }) => fields?.includes(fieldConfig));

  return (holders.length ? holders : files).some(
    ({ extension, bodyKey }) => extension === 'mdx' && keyPath === bodyKey,
  );
};

/**
 * Sanitize a value given in the URL for a new entry, e.g. `?body=…`, to prevent XSS attacks as the
 * preview may not be sanitized: anyone can craft such a URL. `stripTags()` returns `textContent`,
 * which decodes character references, e.g. `&lt;svg&gt;` becomes `<svg>`, so escape any `<` that
 * would start a tag again. Other ones are left as is, e.g. `a < b` in a code span, where Markdown
 * would show the reference itself. Template code and links that run a script are turned into text
 * as well.
 * @param {string} value Value given in the URL.
 * @param {object} [options] Options.
 * @param {boolean} [options.isMdx] Whether the value is read as MDX.
 * @returns {string} Sanitized value.
 */
export const sanitizeDynamicValue = (value, { isMdx = false } = {}) => {
  let text;

  try {
    text = stripTags(value);
  } catch {
    // Fallback for environments where DOMParser is not available (in Vitest). Use a simple regex
    // to remove HTML tags as a basic sanitization measure
    text = value.replace(/<[^>]*>/g, '');
  }

  // Template code is turned into text first, so it can’t hide anything in a link destination
  const safeText = escapeUnsafeDestinations(escapeTemplateOpenings(escapeTagOpenings(text)));

  return isMdx ? escapeMdxSyntax(safeText) : safeText;
};
