import dayjs from 'dayjs';

import { getOrCreate } from '$lib/services/utils/cache';

import { parseDateTimeConfig } from './config.js';
import { getDate, hasDateAndTime } from './parse.js';
import { getTimeZoneKeyPath } from './properties.js';
import { formatInstantInTimeZone, getCurrentValue } from './value.js';
import { isValidTimeZone } from './zones.js';

/**
 * @import { FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 * @import { DateTimeField, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Match a value holding only a date or only a time.
 */
const DATE_OR_TIME_ONLY_REGEX = /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)$/;
/**
 * Field configurations in a chosen time zone, keyed by the original configuration and the zone, as
 * `parseDateTimeConfig()` caches by reference.
 * @type {WeakMap<DateTimeField, Map<string, DateTimeField>>}
 */
const zonedConfigCache = new WeakMap();

/**
 * Get the configuration of a DateTime field whose value is in the given time zone, as if it was set
 * with the `input_timezone` option.
 * @param {DateTimeField} fieldConfig Field configuration.
 * @param {unknown} timeZone Chosen time zone.
 * @returns {DateTimeField} Configuration, the same object for the same arguments. The given one if
 * the time zone is empty or invalid.
 */
export const getZonedFieldConfig = (fieldConfig, timeZone) => {
  if (!isValidTimeZone(timeZone)) {
    return fieldConfig;
  }

  const zone = /** @type {string} */ (timeZone);
  const configs = getOrCreate(zonedConfigCache, fieldConfig, () => new Map());

  // Tells the display that the zone was picked next to the date, rather than set in the
  // configuration
  const { _timeZoneName: timeZoneName } = /** @type {{ _timeZoneName?: string }} */ (
    /** @type {unknown} */ (fieldConfig)
  );

  return getOrCreate(configs, zone, () => {
    const { outputUTC, timeOnly } = parseDateTimeConfig(fieldConfig);

    return {
      ...fieldConfig,
      ...(timeZoneName === undefined ? {} : { _isZonePicked: true }),
      input_timezone: zone === 'UTC' ? 'utc' : zone,
      // Keep the value derived from `picker_utc`, which `input_timezone` would override. A time
      // alone is stored as written in a picked zone, so it isn’t converted to UTC
      output_utc: outputUTC && !(timeOnly && timeZoneName !== undefined),
    };
  });
};

/**
 * Get the configuration to read a field’s value with. For a date/time with a time zone next to it,
 * it’s the one in that zone; see {@link getZonedFieldConfig}. This runs for every entry in lists,
 * so any other field is returned as is right away.
 * @template {Record<string, any>} T
 * @param {object} args Arguments.
 * @param {T} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {FlattenedEntryContent} args.valueMap Flattened entry content.
 * @returns {T} Field configuration.
 */
export const resolveDateTimeFieldConfig = ({ fieldConfig, keyPath, valueMap }) => {
  if (fieldConfig?._timeZoneName === undefined) {
    return fieldConfig;
  }

  const timeZoneKeyPath = /** @type {FieldKeyPath} */ (
    getTimeZoneKeyPath(/** @type {any} */ (fieldConfig), keyPath)
  );

  return /** @type {T} */ (
    /** @type {unknown} */ (
      getZonedFieldConfig(
        /** @type {DateTimeField} */ (/** @type {unknown} */ (fieldConfig)),
        valueMap[timeZoneKeyPath],
      )
    )
  );
};

/**
 * Get the wall-clock time of an instant as the input of a field shows it.
 * @param {Date} date Instant.
 * @param {DateTimeField} fieldConfig Field configuration.
 * @returns {string} Time with seconds in the `YYYY-MM-DDTHH:mm:ss` format.
 */
const getWallTime = (date, fieldConfig) => {
  const { utc, singleCustomTimeZone } = parseDateTimeConfig(fieldConfig);
  const format = 'YYYY-MM-DDTHH:mm:ss';

  if (utc) {
    return dayjs.utc(date).format(format);
  }

  const instant = dayjs(date);

  if (!singleCustomTimeZone) {
    return instant.format(format);
  }

  return formatInstantInTimeZone(instant, singleCustomTimeZone, format);
};

/**
 * Rewrite a stored value for another time zone, keeping its wall-clock time as the input shows it,
 * e.g. 14:30 in New York becomes 14:30 in Tokyo. A wall-clock time that the new zone skips or
 * repeats around a DST change is resolved the same way as one typed in the input. A value that has
 * only a date or a time, or can’t be parsed, is returned as is.
 * @param {object} args Arguments.
 * @param {any} args.value Stored value.
 * @param {DateTimeField} args.fieldConfig Configuration of the subfield, without a chosen zone.
 * @param {string | undefined} args.oldTimeZone Previous zone. Empty for the plain field behavior.
 * @param {string | undefined} args.newTimeZone New zone. Empty for the plain field behavior.
 * @param {InternalLocaleCode} [args.locale] Locale of the content the value belongs to.
 * @returns {any} New value, or the given one.
 */
export const changeTimeZone = ({ value, fieldConfig, oldTimeZone, newTimeZone, locale }) => {
  const { format, dateOnly, timeOnly } = parseDateTimeConfig(fieldConfig);
  // A Unix timestamp can be read as a number from the front matter
  const sValue = format && typeof value === 'number' ? String(value) : value;

  if (
    oldTimeZone === newTimeZone ||
    dateOnly ||
    timeOnly ||
    typeof sValue !== 'string' ||
    DATE_OR_TIME_ONLY_REGEX.test(sValue) ||
    (format && !hasDateAndTime(format))
  ) {
    return value;
  }

  const oldConfig = getZonedFieldConfig(fieldConfig, oldTimeZone);
  const date = getDate(sValue, oldConfig, locale);

  if (!date) {
    return value;
  }

  const newConfig = getZonedFieldConfig(fieldConfig, newTimeZone);

  return getCurrentValue({
    inputValue: getWallTime(date, oldConfig),
    currentValue: sValue,
    fieldConfig: newConfig,
    timeZone: parseDateTimeConfig(newConfig).singleCustomTimeZone,
    locale,
  });
};

/**
 * Write a date given by someone other than the editor, such as a default value, in a time zone: one
 * with a UTC offset keeps its instant, and one without keeps its wall-clock time.
 * @param {object} args Arguments.
 * @param {any} args.value Date.
 * @param {DateTimeField} args.fieldConfig Configuration of the subfield, without a chosen zone.
 * @param {string} args.timeZone Time zone.
 * @param {InternalLocaleCode} [args.locale] Locale of the content the value belongs to.
 * @returns {any} Value to store, or the given one if it can’t be read.
 */
export const writeInTimeZone = ({ value, fieldConfig, timeZone, locale }) => {
  const config = getZonedFieldConfig(fieldConfig, timeZone);
  // A wall-clock time is one in the zone, even in a custom format whose stored values are in UTC
  const date = getDate(String(value), { ...config, output_utc: false }, locale);

  if (!date) {
    return value;
  }

  return getCurrentValue({
    inputValue: getWallTime(date, config),
    currentValue: String(value),
    fieldConfig: config,
    timeZone: parseDateTimeConfig(config).singleCustomTimeZone,
    locale,
  });
};
