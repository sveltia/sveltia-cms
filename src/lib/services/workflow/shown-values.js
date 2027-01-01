/*
 * Whether the control of a field shows a value as it is in the file. A value of another type or
 * shape can be shown as something else, or not at all, e.g. a text in a Number field.
 */

import dayjs from 'dayjs';
import dayjsCustomParseFormat from 'dayjs/plugin/customParseFormat';

import { parseDateTimeConfig } from '$lib/services/contents/fields/date-time/config';
import { getFormatLocale } from '$lib/services/contents/fields/date-time/locales';
import { getNumberInputValue } from '$lib/services/contents/fields/number/helpers';
import { getUnsafeIntegerSource } from '$lib/services/contents/file/integers';
import { isPlainObject } from '$lib/services/utils/object';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 */

dayjs.extend(dayjsCustomParseFormat);

const DECIMAL_REGEX = /^-?\d+(\.\d+)?$/;
const LINE_BREAK_REGEX = /[\r\n]/;
const HEX_COLOR_REGEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const TIME_REGEX = /^\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?$/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}(T00:00(:00)?(\.000)?Z)?$/;

/**
 * An ISO 8601 date, with an optional time and time zone offset, and nothing else.
 */
const DATE_TIME_REGEX =
  /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?( ?(Z|[+-]\d{2}(:?\d{2})?))?)?$/;

/**
 * Check whether a value is a number that is shown as it’s written.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isExactNumber = (value) =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  (Number.isSafeInteger(value) || !getUnsafeIntegerSource(value));

/**
 * Check whether a value is a string or number, which a text input shows as it is.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isText = (value) => typeof value === 'string' || isExactNumber(value);

/**
 * Check whether a map field shows a value, which has to be a GeoJSON geometry of its type with
 * nothing else in it, as only the geometry is drawn.
 * @param {string} value Value.
 * @param {string} type Geometry type.
 * @returns {boolean} Result.
 */
const isShownGeometry = (value, type) => {
  /**
   * Check whether the coordinates are nested lists of numbers.
   * @param {any} item Item.
   * @returns {boolean} Result.
   */
  const isCoordinates = (item) =>
    Array.isArray(item) ? item.every(isCoordinates) : Number.isFinite(item);

  try {
    const geometry = JSON.parse(value);

    return (
      isPlainObject(geometry) &&
      geometry.type === type &&
      Array.isArray(geometry.coordinates) &&
      isCoordinates(geometry.coordinates) &&
      Object.keys(geometry).length === 2
    );
  } catch {
    return false;
  }
};

/**
 * Check whether a DateTime field shows a value.
 * @param {any} field Field configuration.
 * @param {string} value Value.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {boolean} Result.
 */
const isShownDateTime = (field, value, locale) => {
  const { format, dateOnly, timeOnly } = parseDateTimeConfig(field);

  if (timeOnly && TIME_REGEX.test(value)) {
    return true;
  }

  if (dateOnly ? DATE_ONLY_REGEX.test(value) : DATE_TIME_REGEX.test(value)) {
    return true;
  }

  return !!format && dayjs(value, format, getFormatLocale(field, locale), true).isValid();
};

/**
 * Check whether the control of a field holding one value, or one item of a multi-value field,
 * shows a value as it is.
 * @param {any} field Field configuration of a built-in type.
 * @param {any} value Value, neither a list nor an object.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {boolean} Result.
 */
export const isShownValue = (field, value, locale) => {
  const { widget = 'string' } = field;

  // Nothing to show
  if (value === null || value === undefined) {
    return true;
  }

  // Line breaks are removed by a single-line input, and numbers and booleans are written out
  if (widget === 'string') {
    return (
      typeof value === 'boolean' ||
      isExactNumber(value) ||
      (typeof value === 'string' && !LINE_BREAK_REGEX.test(value))
    );
  }

  if (widget === 'boolean') {
    return typeof value === 'boolean';
  }

  if (widget === 'number') {
    if (typeof value !== 'string') {
      return isExactNumber(value);
    }

    // Read as a number by the input, which has to be the one written
    return (
      value === '' ||
      (DECIMAL_REGEX.test(value) &&
        getNumberInputValue({ currentValue: value, fieldConfig: field }) === Number(value))
    );
  }

  if (widget === 'select') {
    return (
      // The option for nothing selected
      value === '' ||
      field.options.some(
        (/** @type {any} */ option) => (isPlainObject(option) ? option.value : option) === value,
      )
    );
  }

  if (widget === 'relation' || widget === 'uuid') {
    return isText(value);
  }

  if (typeof value !== 'string') {
    return false;
  }

  if (widget === 'datetime') {
    return value === '' || isShownDateTime(field, value, locale);
  }

  if (widget === 'color') {
    const alpha = value.match(HEX_COLOR_REGEX)?.[1];

    return (
      value === '' ||
      (HEX_COLOR_REGEX.test(value) &&
        (!!field.enableAlpha || !alpha || alpha.toLowerCase() === 'ff'))
    );
  }

  if (widget === 'map') {
    return value === '' || isShownGeometry(value, field.type ?? 'Point');
  }

  return true;
};
