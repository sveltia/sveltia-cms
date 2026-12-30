import { ENTRY_DATE_FIELD_NAMES } from '$lib/services/contents/entry/canonical-slug';
import { getDateTimeConfigField, isDateTimeField } from '$lib/services/contents/entry/date-time';
import { getAutoNowStages } from '$lib/services/contents/fields/date-time/auto-now';
import { parseDateTimeConfig } from '$lib/services/contents/fields/date-time/config';
import { getDefaultTimeZone } from '$lib/services/contents/fields/date-time/default-zone';
import { getTimeZoneKeyPath } from '$lib/services/contents/fields/date-time/properties';
import { getCurrentStorableValue } from '$lib/services/contents/fields/date-time/value';
import { getZonedFieldConfig } from '$lib/services/contents/fields/date-time/zoned';

/**
 * @import { EntryDraft, ExpandedDateTimeField, InternalEntryCollection } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Get the field holding an entry’s date, which a scheduled publish can set to its time: the first
 * top-level DateTime field, with or without the `fields` option, named `date`, `publishDate` or
 * `publish_date`, as Decap CMS infers it. One with a date and time, rather than a date or a time
 * alone, that isn’t set automatically on every save, which would overwrite the time, and isn’t
 * read-only.
 * @param {EntryDraft} draft Entry draft.
 * @returns {Field | undefined} Field.
 */
export const getEntryDateField = (draft) => {
  const { collection, collectionFile } = draft;
  const { fields = [] } = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  const field = fields.find(
    (item) => isDateTimeField(item) && ENTRY_DATE_FIELD_NAMES.includes(item.name),
  );

  if (!field) {
    return undefined;
  }

  const config = getDateTimeConfigField(field);

  if (
    /** @type {{ readonly?: boolean }} */ (field).readonly ||
    config.readonly ||
    getAutoNowStages(config).includes('update')
  ) {
    return undefined;
  }

  const { dateOnly, timeOnly } = parseDateTimeConfig(config);

  return dateOnly || timeOnly ? undefined : field;
};

/**
 * Set an entry’s date to a given time, formatted as the field stores it: in the default locale,
 * even if it has no value yet, and in every other locale that has the field. A date with a time
 * zone is written in the zone picked, or in the initial one the field allows if none is, which is
 * then saved too.
 * @param {EntryDraft} draft Entry draft to mutate in place.
 * @param {Field} field Field from {@link getEntryDateField}.
 * @param {Date} date Date.
 */
export const setEntryDate = (draft, field, date) => {
  const { defaultLocale, currentValues } = draft;
  const { name } = field;
  const config = getDateTimeConfigField(field);
  const isExpanded = config !== /** @type {unknown} */ (field);
  const keyPath = /** @type {FieldKeyPath} */ (isExpanded ? `${name}.${config.name}` : name);
  const timeZoneKeyPath = getTimeZoneKeyPath(/** @type {any} */ (config), keyPath);

  // The zone for a locale without one of its own
  const fallbackZone = timeZoneKeyPath
    ? currentValues[defaultLocale]?.[timeZoneKeyPath] ||
      getDefaultTimeZone(/** @type {ExpandedDateTimeField} */ (/** @type {unknown} */ (field)))
    : '';

  Object.entries(currentValues).forEach(([locale, valueMap]) => {
    if (locale !== defaultLocale && !(name in valueMap) && !(keyPath in valueMap)) {
      return;
    }

    let fieldConfig = config;

    if (isExpanded) {
      // Remove the placeholder of an object that isn’t there, or a date saved before the field had
      // the `fields` option
      delete valueMap[name];
    }

    if (timeZoneKeyPath) {
      const timeZone = valueMap[timeZoneKeyPath] || fallbackZone;

      if (timeZone) {
        valueMap[timeZoneKeyPath] = timeZone;
        fieldConfig = getZonedFieldConfig(config, timeZone);
      }
    }

    valueMap[keyPath] = getCurrentStorableValue(fieldConfig, { date, locale });
  });
};
