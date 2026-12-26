/**
 * Changes the editor of a DateTime field with the `fields` option makes to the entry draft. The
 * values are written through the draft’s value maps, which copy them to the other locales according
 * to the field’s `i18n` option.
 */

import { addObjectFields, removeObjectFields } from '$lib/services/contents/draft/update/object';
import { getKeysByPrefix, hasObject } from '$lib/services/contents/entry/key-paths';
import {
  findTimeZone,
  getDefaultTimeZone,
} from '$lib/services/contents/fields/date-time/default-zone';
import { getDateTimeSubFields } from '$lib/services/contents/fields/date-time/properties';
import { changeTimeZone } from '$lib/services/contents/fields/date-time/zoned';
import { getTimeZones } from '$lib/services/contents/fields/date-time/zones';
import { isDuplicateIfEmptyField } from '$lib/services/contents/i18n/duplicate-if-empty';
import { isFieldMirrored } from '$lib/services/contents/i18n/fields';

/**
 * @import {
 * DateTimePropertyField,
 * DraftValueStoreKey,
 * EntryDraft,
 * ExpandedDateTimeField,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { DateTimeField, Field, FieldKeyPath, ObjectField } from '$lib/types/public';
 */

/**
 * @typedef {object} DateTimeTarget
 * @property {EntryDraft} draft Entry draft.
 * @property {InternalLocaleCode} locale Locale being edited.
 * @property {DraftValueStoreKey} [valueStoreKey] Key of the values in the draft.
 * @property {FieldKeyPath} keyPath Key path of the DateTime field, which holds an object.
 * @property {ExpandedDateTimeField} fieldConfig Field configuration.
 */

/**
 * Get the time zone the input of a DateTime field with a time zone writes in: the stored one or,
 * before there is a date, the one the date is about to get.
 * @param {object} args Arguments.
 * @param {ExpandedDateTimeField} args.fieldConfig Field configuration.
 * @param {unknown} args.value Stored date.
 * @param {unknown} args.storedZone Stored time zone.
 * @returns {string | undefined} Time zone, or `undefined` for a date without one, which is read as
 * with a plain DateTime field.
 */
export const getInputTimeZone = ({ fieldConfig, value, storedZone }) =>
  typeof storedZone === 'string' && storedZone
    ? storedZone
    : value
      ? undefined
      : getDefaultTimeZone(fieldConfig);

/**
 * Get the time zones to show in the dropdown, and the one selected there.
 * @param {DateTimePropertyField} timeZoneField Subfield holding the time zone.
 * @param {unknown} storedZone Stored time zone.
 * @returns {{ zones: string[], selected: string | undefined }} Options, including the stored zone
 * if it isn’t one of them, and the selected one, which is the option of the same zone as the stored
 * one, even under another name.
 */
export const getTimeZoneChoices = (timeZoneField, storedZone) => {
  const zones = getTimeZones(/** @type {{ options?: string[] }} */ (timeZoneField).options);

  if (typeof storedZone !== 'string' || !storedZone) {
    return { zones, selected: undefined };
  }

  const selected = findTimeZone(zones, storedZone);

  return selected ? { zones, selected } : { zones: [storedZone, ...zones], selected: storedZone };
};

/**
 * Make sure the draft has the object holding the date, unless it’s there already. An optional field
 * left without a date holds `null`, which would otherwise win over the subfields on save.
 * @param {DateTimeTarget} target Target.
 */
const addMissingObject = ({ draft, locale, valueStoreKey = 'currentValues', keyPath, ...args }) => {
  const { fieldConfig } = args;
  const valueStore = draft[valueStoreKey];

  if (
    !getKeysByPrefix(valueStore[locale], `${keyPath}.`, { live: true }).length ||
    (isFieldMirrored(fieldConfig.i18n) &&
      Object.values(valueStore).some((valueMap) => valueMap[keyPath] === null))
  ) {
    addObjectFields({
      draft,
      valueStoreKey,
      locale,
      keyPath,
      fieldConfig: /** @type {ObjectField} */ (/** @type {unknown} */ (fieldConfig)),
    });
  }
};

/**
 * Remove the object of an optional field left without a date. The removal isn’t copied to the
 * locales following the default locale with the `duplicate_if_empty` strategy, so the values are
 * cleared first, which is, and the object is removed from the locales left empty.
 * @param {DateTimeTarget} target Target.
 */
const removeDateTime = ({ draft, locale, valueStoreKey = 'currentValues', keyPath, ...args }) => {
  const { fieldConfig } = args;
  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);
  const dateKeyPath = `${keyPath}.${dateTimeField.name}`;
  const zoneKeyPath = timeZoneField ? `${keyPath}.${timeZoneField.name}` : undefined;
  const valueStore = draft[valueStoreKey];

  const followed =
    valueStoreKey === 'currentValues' &&
    locale === draft.defaultLocale &&
    isDuplicateIfEmptyField(/** @type {Field} */ (/** @type {unknown} */ (dateTimeField)));

  /**
   * Remove the object in a locale.
   * @param {InternalLocaleCode} targetLocale Locale.
   */
  const remove = (targetLocale) => {
    removeObjectFields({
      draft,
      valueStoreKey,
      locale: targetLocale,
      keyPath,
      fieldConfig: /** @type {ObjectField} */ (/** @type {unknown} */ (fieldConfig)),
    });
  };

  if (followed) {
    if (zoneKeyPath) {
      valueStore[locale][zoneKeyPath] = '';
    }

    valueStore[locale][dateKeyPath] = '';
  }

  remove(locale);

  if (followed) {
    Object.entries(valueStore).forEach(([targetLocale, valueMap]) => {
      if (
        targetLocale !== locale &&
        dateKeyPath in valueMap &&
        !valueMap[dateKeyPath] &&
        !(zoneKeyPath && valueMap[zoneKeyPath])
      ) {
        remove(targetLocale);
      }
    });
  }
};

/**
 * Write the date of a DateTime field. The first date of a field that holds a time zone but has none
 * gets the given one, along with the date. A cleared date clears the time zone, and an optional
 * field left without a date is removed altogether.
 * @param {DateTimeTarget & { value: string, timeZone?: string }} args Arguments. `timeZone` is the
 * zone the value is written in.
 */
export const setDateTimeValue = ({ value, timeZone, ...target }) => {
  const { draft, locale, valueStoreKey = 'currentValues', keyPath, fieldConfig } = target;
  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);
  const dateKeyPath = `${keyPath}.${dateTimeField.name}`;
  const zoneKeyPath = timeZoneField ? `${keyPath}.${timeZoneField.name}` : undefined;
  const valueMap = draft[valueStoreKey][locale];
  const currentValue = valueMap[dateKeyPath];
  const storedZone = zoneKeyPath ? valueMap[zoneKeyPath] : undefined;

  if (!value) {
    // There’s nothing to clear
    if (!currentValue && !storedZone) {
      return;
    }

    if (fieldConfig.required === false) {
      removeDateTime(target);

      return;
    }

    if (zoneKeyPath) {
      valueMap[zoneKeyPath] = '';
    }

    valueMap[dateKeyPath] = '';

    return;
  }

  addMissingObject(target);

  // The zone goes first, so the date is validated in it
  if (zoneKeyPath && timeZone && !currentValue && !storedZone) {
    valueMap[zoneKeyPath] = timeZone;
  }

  valueMap[dateKeyPath] = value;
};

/**
 * Write the time zone picked by the user, rewriting the date so it keeps its wall-clock time. A
 * zone never brings back a cleared optional field, so this does nothing without its object.
 * @param {DateTimeTarget & { timeZone: string }} args Arguments.
 */
export const setTimeZone = ({ timeZone, ...target }) => {
  const { draft, locale, valueStoreKey = 'currentValues', keyPath, fieldConfig } = target;
  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);

  if (!timeZoneField) {
    return;
  }

  const dateKeyPath = `${keyPath}.${dateTimeField.name}`;
  const zoneKeyPath = `${keyPath}.${timeZoneField.name}`;
  const valueMap = draft[valueStoreKey][locale];

  // A cleared optional field would otherwise be given its default date again
  if (!hasObject(valueMap, keyPath)) {
    return;
  }

  // A mirrored field can be missing in another locale only. The edited locale needs a date for
  // that, or it would be given one
  if (dateKeyPath in valueMap) {
    addMissingObject(target);
  }

  const value = valueMap[dateKeyPath];

  const newValue = changeTimeZone({
    value,
    fieldConfig: /** @type {DateTimeField} */ (/** @type {unknown} */ (dateTimeField)),
    oldTimeZone: valueMap[zoneKeyPath],
    newTimeZone: timeZone,
    locale,
  });

  valueMap[zoneKeyPath] = timeZone;

  if (newValue !== value) {
    valueMap[dateKeyPath] = newValue;
  }
};
