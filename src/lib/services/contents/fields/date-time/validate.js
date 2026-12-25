import { parseDateTimeConfig } from '$lib/services/contents/fields/date-time/config';
import { getInputValue } from '$lib/services/contents/fields/date-time/value';

/**
 * @import { EntryValidityState, ValidateFieldFuncArgs } from '$lib/types/private';
 * @import { DateTimeField, DateTimeInputType } from '$lib/types/public';
 */

/**
 * @typedef DateTimeFieldValidationDetail
 * @property {boolean} hasMin Whether the field has a minimum value.
 * @property {boolean} hasMax Whether the field has a maximum value.
 * @property {boolean} invalid Whether the value is invalid.
 */

/**
 * Formats of the native date/time input values, along with what turns each into a full UTC date.
 * @type {Record<DateTimeInputType, { regex: RegExp, prefix: string, suffix: string }>}
 */
const INPUT_VALUE_FORMATS = {
  date: { regex: /^\d{4}-\d{2}-\d{2}$/, prefix: '', suffix: 'T00:00Z' },
  time: { regex: /^\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/, prefix: '1970-01-01T', suffix: 'Z' },
  'datetime-local': {
    regex: /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/,
    prefix: '',
    suffix: 'Z',
  },
};

/**
 * Convert a value in the format of a native date/time input to a number that can be compared. The
 * `validity` of an input element isn’t used, because a DOM implementation for Node.js, where
 * `CMS.validateContent()` can run, doesn’t check the range of a date.
 * @param {DateTimeInputType} type Input type.
 * @param {string | undefined} value Value.
 * @returns {number} Timestamp, or `NaN` if the value isn’t in the format, so it’s neither out of
 * range nor a limit, just like in a native input.
 */
const getInputTimestamp = (type, value = '') => {
  const { regex, prefix, suffix } = INPUT_VALUE_FORMATS[type];

  return regex.test(value) ? Date.parse(`${prefix}${value.replace(' ', 'T')}${suffix}`) : NaN;
};

/**
 * Validate a DateTime field value against the field configuration.
 * @param {ValidateFieldFuncArgs} args Arguments.
 * @returns {{ validity: EntryValidityState, detail: DateTimeFieldValidationDetail }} Result.
 */
export const validateDateTimeField = ({ fieldConfig, value, locale }) => {
  const config = /** @type {DateTimeField} */ (fieldConfig);
  const { type, min, max, singleCustomTimeZone: timeZone } = parseDateTimeConfig(config);
  const hasMin = typeof min === 'string' && !!min;
  const hasMax = typeof max === 'string' && !!max;
  let rangeUnderflow = false;
  let rangeOverflow = false;

  if (value && (hasMin || hasMax)) {
    // Convert stored value to native input format for comparison
    const inputValue = getInputValue({
      currentValue: value,
      fieldConfig: config,
      timeZone,
      locale,
    });

    const timestamp = getInputTimestamp(type, inputValue);
    const minTimestamp = getInputTimestamp(type, min);
    const maxTimestamp = getInputTimestamp(type, max);

    if (type === 'time' && minTimestamp > maxTimestamp) {
      // The range crosses midnight, e.g. from 22:00 to 06:00. A native input takes a value outside
      // it as both too late and too early
      rangeUnderflow = timestamp > maxTimestamp && timestamp < minTimestamp;
      rangeOverflow = rangeUnderflow;
    } else {
      rangeUnderflow = timestamp < minTimestamp;
      rangeOverflow = timestamp > maxTimestamp;
    }
  }

  const invalid = rangeUnderflow || rangeOverflow;

  return {
    validity: { rangeUnderflow, rangeOverflow },
    detail: { hasMin, hasMax, invalid },
  };
};

/**
 * Intl.DateTimeFormat instance for formatting time strings in a more human-friendly way.
 */
const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  hour12: true,
  timeZone: 'UTC',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Format a time string (e.g. "14:30") to a more human-friendly format (e.g. "2:30 PM").
 * @param {string} value Time string in "HH:mm" format.
 * @returns {string} Formatted time string.
 */
export const formatTime = (value) =>
  timeFormatter.format(new Date(`1970-01-01T${value}Z`)).toUpperCase();

/**
 * Format a date/time string based on the field type and configuration. For date-only fields, it
 * returns the date part. For time-only fields, it returns the time part formatted in a more
 * human-friendly way. For date-time fields, it returns both parts formatted in a more
 * human-friendly way.
 * @param {DateTimeInputType} type The type of the date/time field.
 * @param {string} value Date/time string in ISO format.
 * @returns {string} Formatted date/time string.
 */
export const getFormattedDateTime = (type, value) => {
  if (type === 'date') {
    return value;
  }

  if (type === 'time') {
    return formatTime(value);
  }

  const [datePart, timePart] = value.split('T');

  return `${datePart}, ${formatTime(timePart)}`;
};
