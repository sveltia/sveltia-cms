/**
 * Reading and writing the attributes of a JSX element, each of which is a field of an editor
 * component.
 */

import { findMdxTokens } from '@sveltia/ui';

import { getCodeKeys } from '$lib/services/contents/fields/code/helpers';
import { isStringOutput } from '$lib/services/contents/fields/number/helpers';
import {
  parseLiteral,
  stringifyLiteral,
} from '$lib/services/contents/fields/rich-text/components/jsx-literals';
import { decodeHTMLEntities } from '$lib/services/utils/html';
import { isPlainObject } from '$lib/services/utils/object';

/**
 * @import { CodeField, Field, NumberField } from '$lib/types/public';
 */

/**
 * Regular expression to match the next attribute in a tag, capturing the name, the equals sign and
 * a string value. The value is an expression if there is an equals sign without a string.
 */
const ATTRIBUTE_REGEX = /\s+([A-Za-z_$][\w$:.-]*)(?:(\s*=\s*)("[^"]*"|'[^']*')?)?/y;

/**
 * Get the source of the MDX syntax at the start of the given text.
 * @param {string} text Text starting with a tag or an expression.
 * @returns {string | undefined} Source, or `undefined` if it can’t be read.
 */
export const readSyntax = (text) => {
  const [token] = findMdxTokens(text).tokens;

  return token?.start === 0 ? text.slice(0, token.end) : undefined;
};

/**
 * Read the attributes of an opening or self-closing tag.
 * @param {string} tag Source of the tag.
 * @param {string} name Name of the element.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if the tag has anything other
 * than attributes with a literal value, e.g. `{...props}`, `{items.length}` or a comment.
 */
export const readAttributes = (tag, name) => {
  /** @type {Map<string, any>} */
  const attributes = new Map();
  const end = tag.length - (/\/\s*>$/.exec(tag)?.[0].length ?? 1);
  let index = name.length + 1;

  while (tag.slice(index, end).trim()) {
    ATTRIBUTE_REGEX.lastIndex = index;

    const [match, key, equalSign, string] = ATTRIBUTE_REGEX.exec(tag) ?? [];

    if (!match || attributes.has(key)) {
      return undefined;
    }

    index += match.length;

    if (!equalSign) {
      attributes.set(key, true);
    } else if (string) {
      // Any other reference, like `&copy;`, would be taken for text
      if (/&(?!(?:amp|lt|gt|quot|apos);)[a-z][a-z\d]*;/i.test(string)) {
        return undefined;
      }

      attributes.set(key, decodeHTMLEntities(string.slice(1, -1)));
    } else {
      const expression = readSyntax(tag.slice(index));

      /* v8 ignore next 3 -- a tag with anything but an expression here isn’t found to begin with */
      if (!expression?.startsWith('{')) {
        return undefined;
      }

      const literal = parseLiteral(expression.slice(1, -1));

      if (!literal) {
        return undefined;
      }

      attributes.set(key, literal.value);
      index += expression.length;
    }
  }

  return Object.fromEntries(attributes);
};

/**
 * Field types that save a string.
 */
const STRING_FIELD_TYPES = [
  'color',
  'datetime',
  'file',
  'image',
  'map',
  'markdown',
  'richtext',
  'string',
  'text',
  'uuid',
];

/**
 * Check if a field saves the type of the given attribute value, so it’s not changed to another one
 * when it’s edited.
 * @param {Field} field Field.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
export const canHoldValue = (field, value) => {
  const { widget = 'string', multiple = false } = /** @type {Record<string, any>} */ (field);

  if (widget === 'list' || multiple) {
    return Array.isArray(value);
  }

  if (STRING_FIELD_TYPES.includes(widget)) {
    return typeof value === 'string';
  }

  switch (widget) {
    case 'boolean':
      return typeof value === 'boolean';
    case 'number':
      // A value type like `int/string` saves the number as a string
      return isStringOutput(/** @type {NumberField} */ (field))
        ? typeof value === 'string'
        : typeof value === 'number';
    case 'select':
      return typeof value !== 'object';
    case 'code':
      return getCodeKeys(/** @type {CodeField} */ (field))
        ? isPlainObject(value)
        : typeof value === 'string';
    case 'keyvalue':
    case 'object':
    case 'seo':
      return isPlainObject(value);
    default:
      // A Compute, Hidden, Relation or custom field can save any type
      return true;
  }
};

/**
 * Write an attribute.
 * @param {Field} field Field.
 * @param {any} value Value.
 * @returns {string} Source with a space before it, or an empty string if the value is empty. So is
 * `false`, unless the field is enabled by default.
 */
export const writeAttribute = (field, value) => {
  const { name, default: defaultValue } = /** @type {Record<string, any>} */ (field);

  if (
    value === undefined ||
    value === null ||
    value === '' ||
    (value === false && defaultValue !== true) ||
    (Array.isArray(value) && !value.length) ||
    (isPlainObject(value) && !Object.keys(value).length)
  ) {
    return '';
  }

  if (value === true) {
    return ` ${name}`;
  }

  // A string over lines would be joined by JSX
  if (typeof value === 'string' && !/[\n\r]/.test(value)) {
    // Only escape an `&` that would be read as a character reference
    return ` ${name}="${value.replace(/&(?=#?\w+;)/g, '&amp;').replaceAll('"', '&quot;')}"`;
  }

  return ` ${name}={${stringifyLiteral(value)}}`;
};
