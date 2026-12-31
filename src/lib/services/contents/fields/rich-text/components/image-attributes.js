import { parseFocalPoint } from '$lib/services/assets/focal-point';
import { getEmptyImagePropertyValue } from '$lib/services/contents/fields/image/properties';
import { toSingleLine } from '$lib/services/contents/fields/rich-text/components/image-markdown';
import { IMAGE_TAG_END_REGEX } from '$lib/services/contents/fields/rich-text/constants';
import { escapeAttr } from '$lib/services/utils/string';

/**
 * @import { RichTextImagePropertyName } from '$lib/types/public';
 */

/**
 * Pattern matching a percentage from 0 to 100, without the percent sign.
 */
const PERCENTAGE_PATTERN = String.raw`(?:100(?:\.0+)?|\d{1,2}(?:\.\d+)?)`;
/**
 * Pattern matching a latitude, from -90 to 90 degrees.
 */
const LATITUDE_PATTERN = String.raw`-?(?:90(?:\.0+)?|[0-8]?\d(?:\.\d+)?)`;
/**
 * Pattern matching a longitude, from -180 to 180 degrees.
 */
const LONGITUDE_PATTERN = String.raw`-?(?:180(?:\.0+)?|(?:1[0-7]\d|\d{1,2})(?:\.\d+)?)`;
/**
 * Regular expression matching the inline style a focal point is saved as.
 */
const FOCUS_STYLE_REGEX = /^object-position:\s*(?<x>\d+(?:\.\d+)?)%\s+(?<y>\d+(?:\.\d+)?)%;?$/;

/**
 * Formatter for a coordinate, which never uses the exponential notation, e.g. `1e-7`.
 */
const coordinateFormatter = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  maximumFractionDigits: 20,
});

/**
 * Parse a size in pixels.
 * @param {string} value Attribute value.
 * @returns {number | undefined} Size, or `undefined` if it’s in another form, e.g. `50%`.
 */
const parseSize = (value) => (/^[1-9]\d*$/.test(value) ? Number(value) : undefined);

/**
 * Create a text attribute.
 * @param {string} name Attribute name.
 * @returns {ImageAttribute} Attribute.
 */
const createTextAttribute = (name) => ({
  name,
  pattern: '[^"\\n]*',
  // eslint-disable-next-line jsdoc/require-jsdoc
  parse: (value) => value,
  // eslint-disable-next-line jsdoc/require-jsdoc
  format: (value) => String(value ?? ''),
});

/**
 * Create an attribute holding a size in pixels.
 * @param {string} name Attribute name.
 * @returns {ImageAttribute} Attribute.
 */
const createSizeAttribute = (name) => ({
  name,
  pattern: String.raw`[1-9]\d*`,
  parse: parseSize,
  // eslint-disable-next-line jsdoc/require-jsdoc
  format: (value) => (value ? String(value) : ''),
});

/**
 * Create an attribute holding a latitude or longitude in degrees.
 * @param {string} name Attribute name.
 * @param {string} pattern Pattern matching a valid value.
 * @returns {ImageAttribute} Attribute.
 */
const createCoordinateAttribute = (name, pattern) => ({
  name,
  pattern,
  // eslint-disable-next-line jsdoc/require-jsdoc
  parse: (value) => (new RegExp(`^${pattern}$`).test(value) ? Number(value) : undefined),
  // Zero is a valid coordinate, and a string is an invalid input to be reported
  // eslint-disable-next-line jsdoc/require-jsdoc
  format: (value) =>
    typeof value === 'number' ? coordinateFormatter.format(value) : String(value ?? ''),
});

/**
 * HTML attribute an image property is saved as.
 * @typedef {object} ImageAttribute
 * @property {string} name Attribute name.
 * @property {string} pattern Pattern matching the attribute values that can be parsed.
 * @property {(value: string) => any} parse Function to get the property value, or `undefined` if
 * the attribute holds something else.
 * @property {(value: any) => string} format Function to get the attribute value. Empty if there’s
 * nothing to save.
 */

/**
 * Attributes of an `<img>` element the image properties are saved as, in the order they’re written.
 * The link and the caption have elements of their own.
 * @type {Record<Exclude<RichTextImagePropertyName, 'link' | 'caption'>, ImageAttribute>}
 */
const IMAGE_ATTRIBUTES = {
  src: createTextAttribute('src'),
  alt: createTextAttribute('alt'),
  title: createTextAttribute('title'),
  class: createTextAttribute('class'),
  width: createSizeAttribute('width'),
  height: createSizeAttribute('height'),
  focus: {
    name: 'style',
    pattern: String.raw`object-position:\s?${PERCENTAGE_PATTERN}%\s${PERCENTAGE_PATTERN}%;?`,
    /* eslint-disable jsdoc/require-jsdoc */
    parse: (value) => {
      const { x, y } = value.trim().match(FOCUS_STYLE_REGEX)?.groups ?? {};

      return parseFocalPoint({ x: Number(x), y: Number(y) });
    },
    // The center is only there if it was written in HTML, e.g. to override the position in a style
    // sheet, as it’s never set by the CMS
    format: (value) => {
      const focus = parseFocalPoint(value);

      return focus ? `object-position: ${focus.x}% ${focus.y}%` : '';
    },
    /* eslint-enable jsdoc/require-jsdoc */
  },
  credit: createTextAttribute('data-credit'),
  description: createTextAttribute('data-description'),
  created_date: createTextAttribute('data-created-date'),
  latitude: createCoordinateAttribute('data-latitude', LATITUDE_PATTERN),
  longitude: createCoordinateAttribute('data-longitude', LONGITUDE_PATTERN),
};

/**
 * Properties Markdown has a syntax for.
 */
const MARKDOWN_PROPERTIES = ['src', 'alt', 'title'];

/**
 * Get the HTML attributes of an image. The `alt` attribute is always there for accessibility, even
 * if empty. The image is written on a single line, so a line break in a value becomes a space.
 * @param {Record<string, any>} props Image properties.
 * @returns {[string, string][]} Attribute names and values, not escaped.
 */
export const getImageAttributes = (props) =>
  Object.entries(IMAGE_ATTRIBUTES).flatMap(([property, { name, format }]) => {
    // The values can come from the clipboard as anything, so this is done for every attribute
    const value = toSingleLine(String(format(props[property])));

    return value || property === 'alt' ? [/** @type {[string, string]} */ ([name, value])] : [];
  });

/**
 * Get the end of the `<img>` element in the given HTML, as written. It’s kept as the `html`
 * property of the image, which also tells that the image was written in HTML and has to stay that
 * way: it can be within other HTML, like a `<picture>` element, where Markdown isn’t processed.
 * @param {string} html HTML of an image, on its own, in a link or in a `<figure>` element.
 * @returns {string} End, e.g. ` />` or `>`.
 */
export const getImageTagEnd = (html) =>
  /** @type {{ groups: Record<string, string> }} */ (html.match(IMAGE_TAG_END_REGEX)).groups.end;

/**
 * Escape an attribute value of an image. One read from HTML is plain text, so something that looks
 * like an entity is part of the text, while one from Markdown can have entities.
 * @param {string} value Value.
 * @param {Record<string, any>} props Image properties.
 * @returns {string} Escaped value.
 */
export const escapeImageAttr = (value, { html }) =>
  html ? value.replaceAll('&', '&amp;').replaceAll('"', '&quot;') : escapeAttr(value);

/**
 * Create the HTML of an image. The element is closed the way it was, or else with a slash, which
 * MDX requires. The `html` property can come from the clipboard, so anything other than the end of
 * a tag is ignored.
 * @param {Record<string, any>} props Image properties.
 * @returns {string} HTML.
 */
export const toImageHTML = (props) =>
  `<img ${getImageAttributes(props)
    .map(([name, value]) => `${name}="${escapeImageAttr(value, props)}"`)
    .join(' ')}${/^\s*\/?>$/.test(props.html) ? toSingleLine(props.html) : ' />'}`;

/**
 * Check whether an image has to be written in HTML, because it was, or because it has a property
 * Markdown has no syntax for.
 * @param {Record<string, any>} props Image properties.
 * @returns {boolean} Result.
 */
export const needsImageHTML = (props) =>
  !!props.html ||
  Object.entries(IMAGE_ATTRIBUTES).some(
    ([property, { format }]) =>
      !MARKDOWN_PROPERTIES.includes(property) && !!format(props[property]),
  );

/**
 * Get the properties of an image from an `<img>` element.
 * @param {Element} img Image element.
 * @param {string[]} properties Properties the image component can hold.
 * @returns {{ props: Record<string, any>, complete: boolean }} Properties, and whether they cover
 * everything the element has, so it can be written back without losing anything.
 */
export const parseImageElement = (img, properties) => {
  const attributes = Object.entries(IMAGE_ATTRIBUTES).filter(([property]) =>
    properties.includes(property),
  );

  /** @type {Record<string, any>} */
  const props = Object.fromEntries(
    attributes.map(([property]) => [
      property,
      getEmptyImagePropertyValue(/** @type {RichTextImagePropertyName} */ (property)),
    ]),
  );

  const complete = [...img.attributes].map(({ name, value }) => {
    const [property, attribute] = attributes.find(([, { name: n }]) => n === name) ?? [];
    const parsedValue = attribute?.parse(value);

    if (property === undefined || parsedValue === undefined) {
      return false;
    }

    props[property] = parsedValue;

    return true;
  });

  return { props, complete: complete.every(Boolean) };
};

/**
 * Get the pattern matching an `<img>` element that has a source and nothing but the attributes the
 * given properties are saved as. The editor keeps the HTML no component matches as it is, so an
 * element with any other attribute, like `loading`, has to be left out here rather than rejected
 * later, or it would be taken as text. Each value is in double quotes and on a single line. The
 * pattern runs on untrusted content, so it’s written to match in linear time: the attributes can’t
 * be confused with each other, and nothing is looked up past the element.
 * @param {string[]} properties Properties the image component can hold.
 * @returns {string} Pattern.
 */
export const getImageTagPattern = (properties) => {
  const others = Object.entries(IMAGE_ATTRIBUTES)
    .filter(([property]) => property !== 'src' && properties.includes(property))
    .map(([, { name, pattern }]) => `${name}="${pattern}"`);

  const otherPattern = String.raw`(?:\s+(?:${others.join('|')}))*`;

  return String.raw`<img${otherPattern}\s+src="[^"\n]+"${otherPattern}\s*\/?>`;
};
