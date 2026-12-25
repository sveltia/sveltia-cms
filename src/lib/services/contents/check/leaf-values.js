import { isObject } from '@sveltia/utils/object';

import { isValueExpected } from '$lib/services/contents/check/field';
import { isFieldMultiple } from '$lib/services/contents/entry/fields';
import { getCodeKeys } from '$lib/services/contents/fields/code/helpers';
import { getDate } from '$lib/services/contents/fields/date-time/parse';
import { isOptionValue } from '$lib/services/contents/fields/select/helpers';
import { escapeKeySegment } from '$lib/services/utils/object';

/**
 * @import { CheckContext } from '$lib/services/contents/check/field';
 * @import { createErrorCollector } from '$lib/services/contents/check/errors';
 * @import { CodeField, DateTimeField, Field, FieldKeyPath, SelectField } from '$lib/types/public';
 */

/**
 * @typedef {object} ValueCheckContext
 * @property {CheckContext} context Context.
 * @property {ReturnType<typeof createErrorCollector>} collector Error collector.
 */

/**
 * Check whether a value is an object or list rather than a single value.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isContainer = (value) => isObject(value) || Array.isArray(value);

/**
 * Check the shape of the value of a field without subfields. A single value where an object is
 * expected, or the other way round in a field taking one value, is reported with the repairs.
 * @param {ValueCheckContext} args Arguments.
 * @param {Field} field Field configuration.
 * @param {any} value Stored value.
 * @param {FieldKeyPath} keyPath Key path.
 */
const checkShape = ({ collector }, field, value, keyPath) => {
  if (isFieldMultiple(field)) {
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (isContainer(item)) {
          collector.addMismatch(`${keyPath}.${index}`);
        }
      });
    }
  } else if (field.widget === 'keyvalue' || field.widget === 'code') {
    const codeOnly =
      field.widget === 'code' && !getCodeKeys(/** @type {CodeField} */ (field)) && isObject(value);

    // An empty list stands for no value
    if (codeOnly || (Array.isArray(value) && value.length)) {
      collector.addMismatch(keyPath);
    } else if (isObject(value)) {
      Object.entries(value).forEach(([key, item]) => {
        if (isContainer(item)) {
          collector.addMismatch(`${keyPath}.${escapeKeySegment(key)}`);
        }
      });
    }
  }
};

/**
 * Check the stored value of a field without subfields: its shape, unknown options, dates that can’t
 * be read, and a blank value the editor replaces with a default one before validating it.
 * @param {ValueCheckContext} args Arguments.
 * @param {Field} field Field configuration.
 * @param {any} value Stored value.
 * @param {FieldKeyPath} keyPath Key path.
 */
export const checkLeafValue = (args, field, value, keyPath) => {
  const { context, collector } = args;
  const { widget = 'string' } = field;

  checkShape(args, field, value, keyPath);

  if (widget === 'boolean' || widget === 'number') {
    if (
      (value === null || value === '') &&
      isValueExpected(context, { fieldConfig: field, keyPath })
    ) {
      collector.addMissing(keyPath, field);
    }
  } else if (widget === 'select') {
    const invalid = [value]
      .flat()
      .some(
        (item) =>
          ![undefined, null, ''].includes(item) &&
          !isContainer(item) &&
          !isOptionValue({ fieldConfig: /** @type {SelectField} */ (field), value: item }),
      );

    if (invalid) {
      collector.add(keyPath, 'optionMismatch', 'The value is not one of the options.');
    }
  } else if (widget === 'datetime' && typeof value === 'string' && value) {
    if (!getDate(value, /** @type {DateTimeField} */ (field), context.locale)) {
      collector.addMismatch(keyPath, 'The value is not a valid date/time.');
    }
  }
};
