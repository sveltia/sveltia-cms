/**
 * Checking which values the attributes of an element written as a tag can hold: each attribute is a
 * field of an editor component.
 */

import { getCodeKeys } from '$lib/services/contents/fields/code/helpers';
import { isStringOutput } from '$lib/services/contents/fields/number/helpers';
import { isPlainObject } from '$lib/services/utils/object';

/**
 * @import { CodeField, Field, NumberField } from '$lib/types/public';
 */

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
  'video',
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
 * Get the value to write as an attribute.
 * @param {Field} field Field.
 * @param {any} value Value.
 * @returns {any} The value, or `undefined` if it’s left out, because it’s empty. So is `false`,
 * unless the field is enabled by default.
 */
export const getAttributeValue = (field, value) => {
  const { default: defaultValue } = /** @type {Record<string, any>} */ (field);

  return value === null ||
    value === '' ||
    (value === false && defaultValue !== true) ||
    (Array.isArray(value) && !value.length) ||
    (isPlainObject(value) && !Object.keys(value).length)
    ? undefined
    : value;
};
