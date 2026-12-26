/**
 * Read the dates of an entry, whether a DateTime field is plain or has the `fields` option, in
 * which case it’s an Object field holding the date/time and possibly its time zone.
 */

import {
  getDateTimeSubFields,
  isExpandedDateTimeField,
} from '$lib/services/contents/fields/date-time/properties';
import { resolveDateTimeFieldConfig } from '$lib/services/contents/fields/date-time/zoned';

/**
 * @import { FlattenedEntryContent } from '$lib/types/private';
 * @import { DateTimeField, Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Check whether a field is a DateTime field, plain or with the `fields` option.
 * @param {Record<string, any> | undefined} field Field configuration.
 * @returns {boolean} Result.
 */
export const isDateTimeField = (field) =>
  field?.widget === 'datetime' || isExpandedDateTimeField(field);

/**
 * Get the configuration describing the date of a DateTime field: the field itself, or the subfield
 * holding the date/time if it has the `fields` option.
 * @param {Field} field DateTime field, plain or expanded.
 * @returns {DateTimeField} Field configuration.
 */
export const getDateTimeConfigField = (field) =>
  /** @type {DateTimeField} */ (
    /** @type {unknown} */ (
      isExpandedDateTimeField(field) ? getDateTimeSubFields(field).dateTimeField : field
    )
  );

/**
 * Find a DateTime field, plain or expanded.
 * @param {Field[]} fields Fields.
 * @param {string} [name] Field name. If omitted or empty, the first DateTime field is found.
 * @returns {Field | undefined} Field.
 */
export const findDateTimeField = (fields, name) =>
  fields.find((field) => isDateTimeField(field) && (!name || field.name === name));

/**
 * Find where to read the date of a field from, and how: for an expanded DateTime field, the
 * date/time in it, and for a date with a time zone next to it, the configuration in that zone. Any
 * other field is returned as is, along with its key path.
 * @template {Record<string, any> | undefined} T
 * @param {object} args Arguments.
 * @param {T} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {FlattenedEntryContent} args.valueMap Flattened entry content.
 * @returns {{ fieldConfig: T, keyPath: FieldKeyPath }} Field configuration and key path of the
 * value.
 */
export const resolveDateTimeValue = ({ fieldConfig, keyPath, valueMap }) => {
  /** @type {any} */
  let config = fieldConfig;
  let valueKeyPath = keyPath;

  if (isExpandedDateTimeField(config)) {
    config = getDateTimeSubFields(config).dateTimeField;

    // A value saved before the field got the `fields` option is a date on its own, without a zone
    if (typeof valueMap[keyPath] === 'string' && valueMap[keyPath]) {
      return { fieldConfig: config, keyPath };
    }

    valueKeyPath = `${keyPath}.${config.name}`;
  }

  return {
    fieldConfig: /** @type {T} */ (
      resolveDateTimeFieldConfig({ fieldConfig: config, keyPath: valueKeyPath, valueMap })
    ),
    keyPath: valueKeyPath,
  };
};
