/**
 * @import {
 * DateTimePropertyField,
 * DateTimePropertyFieldProps,
 * ExpandedDateTimeField,
 * } from '$lib/types/private';
 * @import { DateTimePropertyName, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Properties a DateTime field can hold with the `fields` option. The order is that of the
 * documentation.
 * @type {DateTimePropertyName[]}
 */
export const DATE_TIME_PROPERTY_NAMES = ['datetime', 'timezone'];

/**
 * Check whether the given value is the name of a DateTime field property.
 * @param {unknown} name Value.
 * @returns {name is DateTimePropertyName} Result.
 */
export const isDateTimePropertyName = (name) =>
  /** @type {unknown[]} */ (DATE_TIME_PROPERTY_NAMES).includes(name);

/**
 * Get the property the given subfield of an expanded DateTime field holds. See
 * `expandDateTimeField()` in `services/config/date-time-fields.js`.
 * @param {Record<string, any> | undefined} fieldConfig Field configuration.
 * @returns {DateTimePropertyName | undefined} Property name, or `undefined` for any other field.
 */
export const getDateTimeProperty = (fieldConfig) => fieldConfig?._dateTimeProperty;

/**
 * Check whether the given field is a DateTime field with the `fields` option, expanded into an
 * Object field.
 * @param {Record<string, any> | undefined} fieldConfig Field configuration.
 * @returns {fieldConfig is ExpandedDateTimeField} Result.
 */
export const isExpandedDateTimeField = (fieldConfig) => !!fieldConfig?._dateTimeFields;

/**
 * Get the subfields of an expanded DateTime field.
 * @param {ExpandedDateTimeField} fieldConfig Field configuration.
 * @returns {{ dateTimeField: DateTimePropertyField, timeZoneField: DateTimePropertyField |
 * undefined }} Subfields. There’s always a date/time.
 */
export const getDateTimeSubFields = (fieldConfig) => {
  const { fields } = /** @type {{ fields: DateTimePropertyField[] }} */ (fieldConfig);

  return {
    dateTimeField: /** @type {DateTimePropertyField} */ (
      fields.find((field) => getDateTimeProperty(field) === 'datetime')
    ),
    timeZoneField: fields.find((field) => getDateTimeProperty(field) === 'timezone'),
  };
};

/**
 * Get the key path of the time zone next to the given date/time of the same field.
 * @param {Pick<DateTimePropertyFieldProps, '_timeZoneName'>} fieldConfig Configuration of the
 * subfield holding the date/time.
 * @param {FieldKeyPath} keyPath Key path of the date/time, e.g. `start.datetime`, or
 * `body:c12:start.datetime` in a rich text editor component.
 * @returns {FieldKeyPath | undefined} Key path of the time zone, e.g. `start.timezone`, or
 * `undefined` if the field doesn’t hold one.
 */
export const getTimeZoneKeyPath = ({ _timeZoneName: name }, keyPath) =>
  name === undefined ? undefined : `${keyPath.slice(0, keyPath.lastIndexOf('.') + 1)}${name}`;

/**
 * Get the subfields of an expanded DateTime field along with their key paths.
 * @param {ExpandedDateTimeField} fieldConfig Field configuration.
 * @param {FieldKeyPath} keyPath Key path of the DateTime field.
 * @returns {{ dateTimeField: DateTimePropertyField, timeZoneField: DateTimePropertyField |
 * undefined, dateKeyPath: FieldKeyPath, zoneKeyPath: FieldKeyPath | undefined }} Subfields and key
 * paths. There’s no time zone key path if the field doesn’t hold a time zone.
 */
export const getDateTimeKeyPaths = (fieldConfig, keyPath) => {
  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);

  return {
    dateTimeField,
    timeZoneField,
    dateKeyPath: `${keyPath}.${dateTimeField.name}`,
    zoneKeyPath: timeZoneField ? `${keyPath}.${timeZoneField.name}` : undefined,
  };
};
