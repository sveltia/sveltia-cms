import { ENTRY_DATE_FIELD_NAMES } from '$lib/services/contents/draft/slugs';
import { getAutoNowStages } from '$lib/services/contents/fields/date-time/auto-now';
import { parseDateTimeConfig } from '$lib/services/contents/fields/date-time/config';
import { getCurrentStorableValue } from '$lib/services/contents/fields/date-time/value';

/**
 * @import { EntryDraft, InternalEntryCollection } from '$lib/types/private';
 * @import { DateTimeField } from '$lib/types/public';
 */

/**
 * Get the field holding an entry’s date, which a scheduled publish can set to its time: the first
 * top-level DateTime field named `date`, `publishDate` or `publish_date`, as Decap CMS infers it.
 * One with a date and time, rather than a date or a time alone, that isn’t set automatically on
 * every save, which would overwrite the time, and isn’t read-only.
 * @param {EntryDraft} draft Entry draft.
 * @returns {DateTimeField | undefined} Field.
 */
export const getEntryDateField = (draft) => {
  const { collection, collectionFile } = draft;
  const { fields = [] } = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  const field = /** @type {DateTimeField | undefined} */ (
    fields.find(
      ({ widget, name }) => widget === 'datetime' && ENTRY_DATE_FIELD_NAMES.includes(name),
    )
  );

  if (!field || field.readonly || getAutoNowStages(field).includes('update')) {
    return undefined;
  }

  const { dateOnly, timeOnly } = parseDateTimeConfig(field);

  return dateOnly || timeOnly ? undefined : field;
};

/**
 * Set an entry’s date to a given time, formatted as the field stores it: in the default locale,
 * even if it has no value yet, and in every other locale that has the field.
 * @param {EntryDraft} draft Entry draft to mutate in place.
 * @param {DateTimeField} field Field from {@link getEntryDateField}.
 * @param {Date} date Date.
 */
export const setEntryDate = (draft, field, date) => {
  const { defaultLocale, currentValues } = draft;

  Object.entries(currentValues).forEach(([locale, valueMap]) => {
    if (locale === defaultLocale || field.name in valueMap) {
      valueMap[field.name] = getCurrentStorableValue(field, { date, locale });
    }
  });
};
