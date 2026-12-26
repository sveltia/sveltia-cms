import {
  getDateTimeSubFields,
  isExpandedDateTimeField,
} from '$lib/services/contents/fields/date-time/properties';
import { createContentConverter } from '$lib/services/contents/fields/list/converter';

/**
 * @import { ExpandedDateTimeField } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Convert a date saved on its own, before the `fields` option was added to the DateTime field.
 * @param {any} value Stored value.
 * @param {Field} field Field configuration.
 * @returns {any} Object holding the date, or the value as is if it’s anything else. An empty
 * string, which stands for no date, isn’t removed, so the field isn’t given its default value, as a
 * plain field wouldn’t be: it’s wrapped too or, for an optional field, `null`, which such a field
 * holds without a date. No time zone is guessed.
 */
const convertDateTimeValue = (value, field) => {
  if (typeof value !== 'string' && typeof value !== 'number' && !(value instanceof Date)) {
    return value;
  }

  if (value === '' && /** @type {{ required?: boolean }} */ (field).required === false) {
    return null;
  }

  const { dateTimeField } = getDateTimeSubFields(
    /** @type {ExpandedDateTimeField} */ (/** @type {unknown} */ (field)),
  );

  return { [dateTimeField.name]: value };
};

/**
 * Convert the dates saved as a string, number or `Date`, before the `fields` option was added to
 * the DateTime field, to the object the field holds with the option, at any depth in unflattened
 * entry content, or in the values of a rich text editor component.
 * @see https://github.com/decaporg/decap-cms/issues/7239
 */
export const convertDateTimeValues = createContentConverter({
  matches: isExpandedDateTimeField,
  before: convertDateTimeValue,
});
