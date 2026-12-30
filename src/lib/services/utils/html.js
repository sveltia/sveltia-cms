/**
 * Parse an HTML fragment into the content of a `<template>` element, which is inert: unlike an
 * element in the document, it doesn’t load the media or run the scripts and event handlers found in
 * the HTML, which comes from untrusted field values.
 * @param {string} value HTML.
 * @returns {HTMLTemplateElement} Template holding the parsed nodes.
 */
export const parseHTMLFragment = (value) => {
  const template = document.createElement('template');

  template.innerHTML = value;

  return template;
};

/**
 * Parse the start tag of an element, e.g. `<img src="a.png">`.
 * @param {string} tag Start tag.
 * @returns {Element} Element, without content.
 */
export const parseStartTag = (tag) =>
  /** @type {Element} */ (parseHTMLFragment(tag).content.firstElementChild);

/**
 * Regular expression to match the next attribute in a start tag, capturing the separator before it,
 * the name, and the equals sign and the value, if any. It’s used for one attribute after another,
 * the way HTML is parsed, so text in an attribute value isn’t taken for an attribute.
 * @see https://html.spec.whatwg.org/multipage/parsing.html#before-attribute-name-state
 */
const ATTRIBUTE_REGEX = /([\s/]*)([^\s/>][^\s/>=]*)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+))?/gy;

/**
 * Apply the changes made to an element parsed with {@link parseStartTag} to its start tag. Only the
 * attributes that have been changed or removed are touched, and the rest of the tag is left as
 * written, because it can be JSX in MDX, like `<img src="a.png" style={{ width: 10 }} />`, which
 * wouldn’t survive being serialized as HTML.
 * @param {string} tag Start tag.
 * @param {Element} element Changed element.
 * @returns {string} Start tag.
 */
export const updateStartTag = (tag, element) => {
  const changedNames = new Set(
    [...parseStartTag(tag).attributes]
      .filter(({ name, value }) => element.getAttribute(name) !== value)
      .map(({ name }) => name),
  );

  const [tagStart] = /** @type {RegExpMatchArray} */ (tag.match(/^<[^\s/>]+/));
  const attributes = tag.slice(tagStart.length);

  return `${tagStart}${attributes.replace(
    ATTRIBUTE_REGEX,
    (attribute, separator, name, equal, _value, index) => {
      // Only the first attribute counts if there are several with the same name
      if (!changedNames.delete(name.toLowerCase())) {
        return attribute;
      }

      // Escape every `&`, even one that looks like a reference, as the value has been decoded
      const value = element.getAttribute(name)?.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

      if (value !== undefined) {
        return `${separator}${name}${equal ?? '='}"${value}"`;
      }

      // Keep the next attribute apart from what’s before this one
      return /[\s/>]/.test(attributes[index + attribute.length]) ? '' : separator;
    },
  )}`;
};

/**
 * Replace the value of an attribute in a start tag, leaving everything else as written, including
 * the quotes around the value.
 * @param {string} tag Start tag.
 * @param {string} name Attribute name in lower case.
 * @param {(value: string, quote: string) => string | undefined} getNewValue Function called with
 * the value as written and the quote around it, or an empty string without any, if the tag has the
 * attribute. It returns a new value, escaped as needed, or `undefined` to leave it as is.
 * @returns {string} Start tag.
 */
export const replaceAttributeValue = (tag, name, getNewValue) => {
  const [tagStart] = /** @type {RegExpMatchArray} */ (tag.match(/^<[^\s/>]+/));
  let found = false;

  return `${tagStart}${tag
    .slice(tagStart.length)
    .replace(ATTRIBUTE_REGEX, (attribute, separator, attributeName, equal, value = '') => {
      // Only the first attribute counts if there are several with the same name
      if (found || attributeName.toLowerCase() !== name) {
        return attribute;
      }

      found = true;

      const quote = /^["']/.test(value) ? value[0] : '';
      const newValue = getNewValue(quote ? value.slice(1, -1) : value, quote);

      return newValue === undefined
        ? attribute
        : `${separator}${attributeName}${equal}${quote}${newValue}${quote}`;
    })}`;
};

/**
 * Check if a tag found in a Markdown or HTML text sits inside another tag, e.g. in an attribute
 * value as in `<a title='<img src="a.png">'>`, where it’s text rather than an element. Such a tag
 * isn’t a reference, and must not be serialized again either, as that may change its quotes and
 * break out of the attribute value it’s in.
 * @param {string} value Markdown or HTML.
 * @param {number} index Position of the tag.
 * @returns {boolean} Result.
 */
export const isInsideTag = (value, index) => {
  const start = value.lastIndexOf('<', index - 1);

  // A `<` not followed by a letter, as in `a < b`, doesn’t start a tag
  return (
    index > 0 && start > value.lastIndexOf('>', index - 1) && /[a-z]/i.test(value[start + 1] ?? '')
  );
};

/**
 * Named HTML character references that are decoded, besides numeric ones.
 * @type {Record<string, string>}
 */
const HTML_ENTITY_MAP = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/**
 * Decode the HTML character references in the given text, e.g. one returned by a translator taking
 * HTML, which escapes special characters such as `&` and `"` in its output. Each reference is
 * decoded once, so text escaped with `escapeHTML()` comes back as it was. An unknown named
 * reference is left as is.
 * @param {string} text Text with character references.
 * @returns {string} Decoded text.
 */
export const decodeHTMLEntities = (text) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (ref, dec, hex, name) => {
    if (name) {
      return HTML_ENTITY_MAP[name.toLowerCase()];
    }

    const codePoint = dec ? Number(dec) : Number.parseInt(hex, 16);

    return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : ref;
  });
