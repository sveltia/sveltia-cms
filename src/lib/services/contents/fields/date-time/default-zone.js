/**
 * The time zone a DateTime field with the `fields` option starts with: that of a new date, and the
 * zone subfield of a default value.
 */

import { isObject } from '@sveltia/utils/object';

import { isArrayItemKeyPath } from '$lib/services/contents/entry/key-paths';
import { parseDateTimeConfig } from '$lib/services/contents/fields/date-time/config';
import { convertDateTimeValues } from '$lib/services/contents/fields/date-time/convert';
import {
  getDateTimeSubFields,
  isExpandedDateTimeField,
} from '$lib/services/contents/fields/date-time/properties';
import { getCurrentStorableValue } from '$lib/services/contents/fields/date-time/value';
import {
  getZonedFieldConfig,
  writeInTimeZone,
} from '$lib/services/contents/fields/date-time/zoned';
import {
  getCanonicalTimeZone,
  getInitialZone,
  getTimeZones,
  isValidTimeZone,
} from '$lib/services/contents/fields/date-time/zones';
import { createContentConverter } from '$lib/services/contents/fields/list/converter';
import { localizeDefaultValue } from '$lib/services/contents/i18n/options';

/**
 * @import {
 * DateTimePropertyField,
 * ExpandedDateTimeField,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { DateTimeField, Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Find the option naming the same time zone as the given name, which can be a legacy one.
 * @param {string[]} zones Options.
 * @param {string} timeZone Time zone name.
 * @returns {string | undefined} Option, as it’s listed.
 */
export const findTimeZone = (zones, timeZone) =>
  zones.find((zone) => getCanonicalTimeZone(zone) === getCanonicalTimeZone(timeZone));

/**
 * Get the time zone a date is in when it’s first set: the one from `input_timezone`, or the first
 * of the field’s `options` if that isn’t listed.
 * @param {ExpandedDateTimeField} fieldConfig Field configuration.
 * @returns {string | undefined} Time zone, or `undefined` if the field doesn’t hold one, or it
 * can’t be told.
 */
export const getDefaultTimeZone = (fieldConfig) => {
  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);

  if (!timeZoneField) {
    return undefined;
  }

  const initialZone = getInitialZone(
    /** @type {DateTimeField} */ (/** @type {unknown} */ (dateTimeField)),
  );

  const { options } = /** @type {{ options?: string[] }} */ (timeZoneField);
  const zones = getTimeZones(options).filter(isValidTimeZone);

  return findTimeZone(zones, initialZone) ?? (options?.length ? zones[0] : undefined);
};

/**
 * Get the name of a time zone to store for the given one, as written by someone other than the
 * editor.
 * @param {DateTimePropertyField} timeZoneField Subfield holding the time zone.
 * @param {unknown} name Time zone name.
 * @returns {string | undefined} Name as it’s listed, or `undefined` if the field can’t hold it.
 */
export const matchTimeZone = (timeZoneField, name) => {
  if (!isValidTimeZone(name)) {
    return undefined;
  }

  const timeZone = /** @type {string} */ (name);
  const { options } = /** @type {{ options?: string[] }} */ (timeZoneField);

  return findTimeZone(getTimeZones(options), timeZone) ?? (options?.length ? undefined : timeZone);
};

/**
 * Give a default date its time zone, and write the date in it: `{{now}}` as the current wall-clock
 * time there, a date without a UTC offset with its wall-clock time kept, and one with an offset as
 * the same instant. A zone given along with the date wins if the field can hold it. A date-only or
 * time-only value is kept as is. There’s no zone without a date.
 * @param {object} args Arguments.
 * @param {ExpandedDateTimeField} args.fieldConfig Field configuration.
 * @param {unknown} args.value Default date.
 * @param {unknown} args.timeZone Time zone given along with it, if any.
 * @param {boolean} [args.now] Whether the default is `{{now}}`.
 * @param {InternalLocaleCode} [args.locale] Locale of the content the value belongs to.
 * @returns {{ value: unknown, timeZone: string }} Date and zone. The zone is an empty string if
 * there’s none.
 */
export const zoneDefaultDate = ({ fieldConfig, value, timeZone, now = false, locale }) => {
  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);

  if (!timeZoneField || !value) {
    return { value, timeZone: '' };
  }

  const zone = matchTimeZone(timeZoneField, timeZone) ?? getDefaultTimeZone(fieldConfig);

  if (!zone) {
    return { value, timeZone: '' };
  }

  const config = /** @type {DateTimeField} */ (/** @type {unknown} */ (dateTimeField));
  const { dateOnly, timeOnly } = parseDateTimeConfig(config);

  if (now || value === '{{now}}') {
    return {
      value: getCurrentStorableValue(getZonedFieldConfig(config, zone), { locale }),
      timeZone: zone,
    };
  }

  return {
    // The date or time alone doesn’t change with the zone
    value:
      dateOnly || timeOnly
        ? value
        : writeInTimeZone({ value, fieldConfig: config, timeZone: zone, locale }),
    timeZone: zone,
  };
};

/**
 * Give the date/time subfield of an expanded DateTime field, filled with its default value, the
 * time zone next to it. See {@link zoneDefaultDate}. Any other field is left as is.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Flattened content, modified in place.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {Record<string, string>} args.dynamicValues Dynamic default values.
 * @param {boolean} [args.onlyIfNoZone] Whether to leave a date that has a time zone, or none of its
 * own default, alone, as when the default value is restored.
 */
export const applyDefaultTimeZone = ({
  content,
  keyPath,
  fieldConfig,
  locale,
  defaultLocale,
  dynamicValues,
  onlyIfNoZone = false,
}) => {
  if (!isExpandedDateTimeField(fieldConfig)) {
    return;
  }

  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);

  if (!timeZoneField) {
    return;
  }

  const dateKeyPath = `${keyPath}.${dateTimeField.name}`;
  const zoneKeyPath = `${keyPath}.${timeZoneField.name}`;
  const value = content[dateKeyPath];

  const { default: defaultValue } = /** @type {DateTimeField} */ (
    localizeDefaultValue({
      fieldConfig: /** @type {Field} */ (/** @type {unknown} */ (dateTimeField)),
      locale,
      defaultLocale,
    })
  );

  // As `populateDefaultValue()` does, ignore the dynamic value of a list item
  const dynamicValue =
    Object.hasOwn(dynamicValues, dateKeyPath) && !isArrayItemKeyPath(dateKeyPath)
      ? dynamicValues[dateKeyPath].trim()
      : '';

  const raw = dynamicValue || defaultValue;

  if (onlyIfNoZone && (content[zoneKeyPath] || raw === undefined)) {
    return;
  }

  const zoned = zoneDefaultDate({
    fieldConfig,
    value,
    timeZone: content[zoneKeyPath],
    now: raw === '{{now}}',
    locale,
  });

  if (value) {
    content[dateKeyPath] = zoned.value;
  }

  if (zoned.timeZone || Object.hasOwn(content, zoneKeyPath)) {
    content[zoneKeyPath] = zoned.timeZone;
  }
};

/**
 * Give the date in the default value of an expanded DateTime field its time zone.
 * @param {object} args Arguments.
 * @param {any} args.value Value of the field.
 * @param {Field} args.field Field configuration.
 * @param {InternalLocaleCode} args.locale Locale.
 * @returns {any} Value, or the same one if it holds no date or the field no time zone.
 */
const zoneDefaultObject = ({ value, field, locale }) => {
  if (!isObject(value)) {
    return value;
  }

  const fieldConfig = /** @type {ExpandedDateTimeField} */ (/** @type {unknown} */ (field));
  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);
  const object = /** @type {Record<string, unknown>} */ (value);
  const date = object[dateTimeField.name];

  if (!timeZoneField || !date) {
    return value;
  }

  const zoned = zoneDefaultDate({
    fieldConfig,
    value: date,
    timeZone: object[timeZoneField.name],
    locale,
  });

  return {
    ...object,
    [dateTimeField.name]: zoned.value,
    [timeZoneField.name]: zoned.timeZone,
  };
};

/**
 * Give the dates in the default value of an Object or List field, which holds them as is, their
 * time zones.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration, with the default value of the locale.
 * @param {InternalLocaleCode} args.locale Locale.
 * @returns {Field} Field configuration, the same object if nothing changes.
 */
export const zoneContainerDefault = ({ fieldConfig, locale }) => {
  const { default: defaultValue, name } = /** @type {{ default?: unknown, name: string }} */ (
    fieldConfig
  );

  if (!isObject(defaultValue) && !Array.isArray(defaultValue)) {
    return fieldConfig;
  }

  /**
   * Zone the date of a field.
   * @param {any} value Field value.
   * @param {Field} field Field configuration.
   * @returns {any} Value.
   */
  const before = (value, field) => zoneDefaultObject({ value, field, locale });
  const convert = createContentConverter({ matches: isExpandedDateTimeField, before });

  // A date can be given on its own, without the object holding it
  const converted = convert(convertDateTimeValues({ [name]: defaultValue }, [fieldConfig]), [
    fieldConfig,
  ])[name];

  return converted === defaultValue
    ? fieldConfig
    : /** @type {Field} */ ({ ...fieldConfig, default: converted });
};
