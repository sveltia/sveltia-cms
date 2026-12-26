import { getOrCreate, once } from '$lib/services/utils/cache';

import { parseDateTimeConfig } from './config.js';
import { getOffsetFormatter } from './timezone.js';

/**
 * @import { DateTimeField } from '$lib/types/public';
 */

// cspell:ignore Nuuk Jujuy Kolkata Minh Enderbury Kanton Pohnpei Chuuk Asmera Catamarca Atikokan

/**
 * Current names of the time zones that some engines, V8 among them, still list by a legacy name,
 * keyed by the legacy name.
 * @type {Map<string, string>}
 */
const MODERN_TIME_ZONE_NAMES = new Map(
  Object.entries({
    'Africa/Asmera': 'Africa/Asmara',
    'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
    'America/Catamarca': 'America/Argentina/Catamarca',
    'America/Coral_Harbour': 'America/Atikokan',
    'America/Cordoba': 'America/Argentina/Cordoba',
    'America/Godthab': 'America/Nuuk',
    'America/Indianapolis': 'America/Indiana/Indianapolis',
    'America/Jujuy': 'America/Argentina/Jujuy',
    'America/Louisville': 'America/Kentucky/Louisville',
    'America/Mendoza': 'America/Argentina/Mendoza',
    'Asia/Calcutta': 'Asia/Kolkata',
    'Asia/Katmandu': 'Asia/Kathmandu',
    'Asia/Rangoon': 'Asia/Yangon',
    'Asia/Saigon': 'Asia/Ho_Chi_Minh',
    'Atlantic/Faeroe': 'Atlantic/Faroe',
    'Europe/Kiev': 'Europe/Kyiv',
    'Pacific/Enderbury': 'Pacific/Kanton',
    'Pacific/Ponape': 'Pacific/Pohnpei',
    'Pacific/Truk': 'Pacific/Chuuk',
  }),
);

/**
 * Results of {@link isValidTimeZone}, keyed by the name.
 * @type {Map<string, boolean>}
 */
const validityCache = new Map();

/**
 * Check whether this browser’s `Intl` accepts the given time zone name.
 * @param {unknown} name Time zone name.
 * @returns {boolean} Result. `false` for a non-string or empty value.
 */
export const isValidTimeZone = (name) => {
  if (typeof name !== 'string' || !name) {
    return false;
  }

  return getOrCreate(validityCache, name, () => {
    try {
      getOffsetFormatter(name);

      return true;
    } catch {
      return false;
    }
  });
};

/**
 * Get the current name of a time zone known by a legacy name, if this browser accepts it.
 * @param {string} name Time zone name.
 * @returns {string} Current name, or the given name.
 */
export const getCanonicalTimeZone = (name) => {
  const modernName = MODERN_TIME_ZONE_NAMES.get(name);

  return modernName && isValidTimeZone(modernName) ? modernName : name;
};

/**
 * Get the names of all the time zones, built once, as there are several hundred of them.
 * @returns {string[]} Sorted IANA time zone names, including `UTC`.
 */
const getAllTimeZones = once(() =>
  // V8 leaves out `UTC`
  [...new Set([...Intl.supportedValuesOf('timeZone').map(getCanonicalTimeZone), 'UTC'])].sort(),
);

/**
 * Get the time zones to choose from.
 * @param {string[]} [options] Time zones configured for the field.
 * @returns {string[]} The given time zones in their order, or all of them, sorted.
 */
export const getTimeZones = (options) => [
  ...(options?.length ? new Set(options) : getAllTimeZones()),
];

/**
 * Get the browser’s time zone.
 * @returns {string} Time zone name, or an empty string if it can’t be told.
 */
const getBrowserTimeZone = () => {
  try {
    return getCanonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
  } catch {
    return '';
  }
};

/**
 * Get the time zone a date is in when it’s first set, according to the `input_timezone` option.
 * @param {DateTimeField} fieldConfig Field configuration.
 * @returns {string} `UTC`, the browser’s time zone, or the configured IANA time zone name.
 */
export const getInitialZone = (fieldConfig) => {
  const { inputTimeZone } = parseDateTimeConfig(fieldConfig);

  if (inputTimeZone === 'utc') {
    return 'UTC';
  }

  return inputTimeZone === 'local' ? getBrowserTimeZone() : inputTimeZone;
};

/**
 * Get the label of a time zone option, with the offset and the full name, so that it can be found
 * by either the region or the city, e.g. `(-05:00) America/New York`.
 * @param {string} timeZone IANA time zone name.
 * @param {Date} [date] Date to get the offset at. Defaults to the current date.
 * @returns {string} Label, or the given name if the time zone is invalid.
 */
export const getTimeZoneOptionLabel = (timeZone, date = new Date()) => {
  if (!isValidTimeZone(timeZone)) {
    return timeZone;
  }

  const { value } = /** @type {Intl.DateTimeFormatPart} */ (
    getOffsetFormatter(timeZone)
      .formatToParts(date)
      .find((part) => part.type === 'timeZoneName')
  );

  // A zero offset is formatted as `GMT` alone
  const offset = value.replace('GMT', '') || '+00:00';

  return `(${offset}) ${timeZone.replaceAll('_', ' ')}`;
};
