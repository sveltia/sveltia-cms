import dayjs from 'dayjs';
import dayjsAdvancedFormat from 'dayjs/plugin/advancedFormat';
import dayjsCustomParseFormat from 'dayjs/plugin/customParseFormat';
import dayjsLocalizedFormat from 'dayjs/plugin/localizedFormat';
import dayjsTimeZone from 'dayjs/plugin/timezone';
import dayjsUTC from 'dayjs/plugin/utc';

import { getCanonicalLocale } from '$lib/services/contents/i18n';
import { getOrCreate } from '$lib/services/utils/cache';
import {
  DATE_FORMAT_OPTIONS,
  DATE_REGEX,
  getDateTimeFormatter,
  TIME_FORMAT_OPTIONS,
  TIME_SUFFIX_REGEX,
} from '$lib/services/utils/date';

import { parseDateTimeConfig } from './config.js';
import { parseOffset } from './epoch.js';
import { getFormatLocale } from './locales.js';
import {
  getDate,
  getStoredValueTimeZone,
  hasOffsetOutsideFormat,
  hasOffsetToken,
  isConvertedFromUTC,
  isValidDate,
  parseWithFormatFallback,
} from './parse.js';
import { formatAtOffset, formatInstantInTimeZone } from './value.js';

/**
 * @import { Dayjs } from 'dayjs';
 * @import { InternalLocaleCode } from '$lib/types/private';
 * @import { DateTimeField } from '$lib/types/public';
 */

dayjs.extend(dayjsAdvancedFormat);
dayjs.extend(dayjsCustomParseFormat);
dayjs.extend(dayjsLocalizedFormat);
dayjs.extend(dayjsUTC);
dayjs.extend(dayjsTimeZone);

/**
 * Options for {@link getDisplayFormatter}, keyed by the parts shown and the time zone, so the same
 * object is passed for the same options, which the formatters are cached by. The keys come from the
 * site configuration, so the cache stays small.
 * @type {Map<string, Intl.DateTimeFormatOptions>}
 */
const displayOptionsCache = new Map();

/**
 * Get a cached formatter for {@link getDateTimeFieldDisplayValue}. The options are the same as the
 * ones the `Date` locale methods would be given, so the output is identical. A display value is
 * resolved for every referenced entry when the options of a Relation field are built, so creating
 * a formatter for each would be slow.
 * @param {object} args Arguments.
 * @param {string | undefined} args.locale Canonical locale.
 * @param {'date' | 'time' | 'datetime'} args.parts Parts to be shown.
 * @param {string | undefined} args.timeZone Time zone.
 * @returns {Intl.DateTimeFormat} Formatter.
 */
const getDisplayFormatter = ({ locale, parts, timeZone }) =>
  getDateTimeFormatter(
    locale,
    getOrCreate(displayOptionsCache, `${parts}|${timeZone ?? ''}`, () => ({
      ...(parts === 'time' ? undefined : DATE_FORMAT_OPTIONS),
      ...(parts === 'date' ? undefined : TIME_FORMAT_OPTIONS),
      timeZone,
    })),
  );

/**
 * Match a UTC offset written in a value, like `+09:00` or `-0800`.
 */
const OFFSET_TEXT_REGEX = /[+-]\d{2}:?\d{2}/g;

/**
 * Check if a value in a format with a UTC offset token is written in the format exactly, with one
 * of the offsets it contains. Day.js reads such a value as an instant in the browser’s time zone,
 * so its strict mode would only accept a value written with the browser’s offset.
 * @param {string} value Stored value.
 * @param {Dayjs} instant Instant the value was parsed as.
 * @param {string} format Format string.
 * @param {string} [localeKey] Day.js locale, as returned by `getFormatLocale()`.
 * @returns {boolean} Result.
 */
const isWrittenWithOffset = (value, instant, format, localeKey) =>
  [...new Set(value.match(OFFSET_TEXT_REGEX))].some(
    (offset) => formatAtOffset(instant.valueOf(), parseOffset(offset), format, localeKey) === value,
  );

/**
 * Get the display value of a value stored in the custom format of the field.
 * @param {object} args Arguments.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {DateTimeField} args.fieldConfig Field configuration.
 * @param {string} args.format Format of the field.
 * @param {string} args.currentValue Stored value.
 * @param {boolean} args.forDisplay See {@link getDateTimeFieldDisplayValue}.
 * @returns {string} Display value in the same format.
 */
const getFormattedDisplayValue = ({ locale, fieldConfig, format, currentValue, forDisplay }) => {
  const { utc, singleCustomTimeZone } = parseDateTimeConfig(fieldConfig);
  const localeKey = getFormatLocale(fieldConfig, locale);
  const storedTimeZone = getStoredValueTimeZone(fieldConfig);
  const convertedFromUTC = isConvertedFromUTC(fieldConfig, { outputFormat: format, forDisplay });

  // A value with an offset the format can’t hold, like an ISO 8601 value written before the format
  // was set, is an instant shown in the field’s time zone, and so is a value stored in UTC. Any
  // other value is shown as written, which is also much faster than converting it
  if (convertedFromUTC || hasOffsetOutsideFormat(currentValue, format)) {
    const date = getDate(currentValue, fieldConfig, locale);
    const timeZone = !convertedFromUTC ? storedTimeZone : utc ? 'UTC' : singleCustomTimeZone;

    return date ? formatInstantInTimeZone(dayjs(date), timeZone, format, localeKey) : '';
  }

  const parsed = parseWithFormatFallback({
    value: currentValue,
    format,
    parseAsUTC: utc,
    localeKey,
  });

  if (!parsed.isValid()) {
    // eslint-disable-next-line no-console
    console.error('Invalid Date', currentValue);

    return '';
  }

  if (!hasOffsetToken(format)) {
    return parsed.format(format);
  }

  // Day.js reads a value with an offset, or a Unix timestamp, as an instant in the browser’s time
  // zone. One written in the format is shown as written; any other, like an ISO 8601 value written
  // before the format was set, is shown in the field’s time zone, like the input does
  return isWrittenWithOffset(currentValue, parsed, format, localeKey)
    ? currentValue
    : formatInstantInTimeZone(parsed, storedTimeZone, format, localeKey);
};

/**
 * Get the display value of a DateTime field.
 * @param {object} args Arguments.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {DateTimeField} args.fieldConfig Field configuration.
 * @param {string | undefined} args.currentValue Stored value.
 * @param {boolean} [args.forDisplay] Whether the value is to be displayed rather than stored or
 * used in a URL. See `isConvertedFromUTC()`.
 * @returns {string} Display value.
 */
export const getDateTimeFieldDisplayValue = ({
  locale,
  fieldConfig,
  currentValue,
  forDisplay = true,
}) => {
  const { format, dateOnly, timeOnly, utc, singleCustomTimeZone } =
    parseDateTimeConfig(fieldConfig);

  const displayTimeZone = utc ? 'UTC' : singleCustomTimeZone;

  if (typeof currentValue !== 'string' || !currentValue.trim()) {
    return '';
  }

  if (format) {
    return getFormattedDisplayValue({ locale, fieldConfig, format, currentValue, forDisplay });
  }

  const date = getDate(currentValue, fieldConfig, locale);
  const canonicalLocale = getCanonicalLocale(locale);

  if (!isValidDate(date)) {
    return '';
  }

  if (timeOnly) {
    return getDisplayFormatter({
      locale: canonicalLocale,
      parts: 'time',
      timeZone: displayTimeZone,
    }).format(date);
  }

  if (dateOnly) {
    // `getDate()` reads a date as UTC midnight, which the custom time zone would show as the
    // previous day west of UTC, so only a value with a time is shown in that zone
    return getDisplayFormatter({
      locale: canonicalLocale,
      parts: 'date',
      timeZone:
        utc || DATE_REGEX.test(currentValue) || TIME_SUFFIX_REGEX.test(currentValue)
          ? 'UTC'
          : displayTimeZone,
    }).format(date);
  }

  return getDisplayFormatter({
    locale: canonicalLocale,
    parts: 'datetime',
    timeZone: displayTimeZone,
  }).format(date);
};
