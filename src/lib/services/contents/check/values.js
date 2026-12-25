import { isObject } from '@sveltia/utils/object';

import { isShown, isValueExpected } from '$lib/services/contents/check/field';
import { checkLeafValue } from '$lib/services/contents/check/leaf-values';
import { hasRequiredSingleItem } from '$lib/services/contents/fields/list/defaults';

/**
 * @import { CheckContext } from '$lib/services/contents/check/field';
 * @import { createErrorCollector } from '$lib/services/contents/check/errors';
 * @import { ValueCheckContext } from '$lib/services/contents/check/leaf-values';
 * @import {
 * Field,
 * FieldKeyPath,
 * FieldWithSubFields,
 * FieldWithTypes,
 * ListField,
 * ListFieldWithSubField,
 * } from '$lib/types/public';
 */

/**
 * Check the stored values of the fields, and of those below them.
 * @param {ValueCheckContext} args Arguments.
 * @param {Field[]} fields Field configurations.
 * @param {Record<string, any>} object Object holding the values.
 * @param {string} prefix Key path of the object followed by a period, or an empty string.
 */
const checkFields = (args, fields, object, prefix) => {
  fields.forEach((field) => {
    // eslint-disable-next-line no-use-before-define
    checkField(args, field, object[field.name], `${prefix}${field.name}`);
  });
};

/**
 * Check the stored value of an Object field or a List field item, which has subfields or variable
 * types.
 * @param {ValueCheckContext} args Arguments.
 * @param {Field} field Object or List field configuration.
 * @param {Record<string, any>} value Object.
 * @param {FieldKeyPath} keyPath Key path of the object.
 */
const checkObject = (args, field, value, keyPath) => {
  const { fields } = /** @type {FieldWithSubFields} */ (field);
  const { types, typeKey = 'type' } = /** @type {FieldWithTypes} */ (field);

  if (!types) {
    checkFields(args, fields, value, `${keyPath}.`);

    return;
  }

  const typeName = value[typeKey];
  const type = types.find(({ name }) => name === typeName);

  if (!type) {
    args.collector.add(
      `${keyPath}.${typeKey}`,
      'optionMismatch',
      typeName === undefined
        ? 'The type name is missing.'
        : `The type name "${typeName}" is not configured.`,
    );

    return;
  }

  checkFields(args, type.fields ?? [], value, `${keyPath}.`);
};

/**
 * Check the stored value of a List field.
 * @param {ValueCheckContext} args Arguments.
 * @param {ListField} field Field configuration.
 * @param {any} value Value.
 * @param {FieldKeyPath} keyPath Key path.
 */
const checkList = (args, field, value, keyPath) => {
  const { locale } = args.context;

  if (!Array.isArray(value)) {
    return;
  }

  // The editor adds the item of a required single-item list before validating it
  if (!value.length && hasRequiredSingleItem({ fieldConfig: field, locale })) {
    if (isValueExpected(args.context, { fieldConfig: field, keyPath })) {
      args.collector.addMissing(keyPath, field);
    }
  }

  const { field: subField } = /** @type {ListFieldWithSubField} */ (field);
  const { fields, types } = /** @type {FieldWithSubFields & FieldWithTypes} */ (field);

  value.forEach((item, index) => {
    if (subField) {
      // eslint-disable-next-line no-use-before-define
      checkField(args, subField, item, `${keyPath}.${index}`);
    } else if ((fields || types) && isObject(item)) {
      checkObject(args, field, item, `${keyPath}.${index}`);
    } else if (Array.isArray(item) || (!fields && !types && isObject(item))) {
      // The items of a simple list are strings, and those of the others objects
      args.collector.addMismatch(`${keyPath}.${index}`);
    }
  });
};

/**
 * Check the stored value of a field, and those of the fields below it.
 * @param {ValueCheckContext} args Arguments.
 * @param {Field} field Field configuration.
 * @param {any} value Stored value.
 * @param {FieldKeyPath} keyPath Key path.
 */
const checkField = (args, field, value, keyPath) => {
  if (value === undefined || !isShown(args.context, keyPath)) {
    return;
  }

  if (field.widget === 'list') {
    checkList(args, /** @type {ListField} */ (field), value, keyPath);
  } else if (field.widget !== 'object') {
    checkLeafValue(args, field, value, keyPath);
  } else if (isObject(value)) {
    checkObject(args, field, value, keyPath);
  } else if (Array.isArray(value) && value.length) {
    args.collector.addMismatch(keyPath);
  }
};

/**
 * Check the stored values against the things the validation of a draft doesn’t look at.
 * @param {object} args Arguments.
 * @param {CheckContext} args.context Context.
 * @param {Record<string, any>} args.content Stored content, not flattened.
 * @param {ReturnType<typeof createErrorCollector>} args.collector Error collector.
 */
export const reportValues = ({ context, content, collector }) => {
  checkFields({ context, collector }, context.draft.fields, content, '');
};
