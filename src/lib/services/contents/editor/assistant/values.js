/**
 * Values written by the AI model, which are converted to the type of the field they’re for.
 */

import {
  getDateTimeParentField,
  getDateTimeZoneForEdit,
} from '$lib/services/contents/editor/assistant/date-time';
import { restoreFileURLs } from '$lib/services/contents/editor/assistant/files';
import { isFieldMultiple } from '$lib/services/contents/entry/fields';
import {
  getColorFieldValue,
  parseColorFieldValue,
} from '$lib/services/contents/fields/color/helpers';
import { parseDateTimeConfig } from '$lib/services/contents/fields/date-time/config';
import { matchTimeZone } from '$lib/services/contents/fields/date-time/default-zone';
import {
  getDateTimeProperty,
  getDateTimeSubFields,
} from '$lib/services/contents/fields/date-time/properties';
import {
  getCurrentValue as getDateTimeValue,
  getInputValue,
} from '$lib/services/contents/fields/date-time/value';
import { getZonedFieldConfig } from '$lib/services/contents/fields/date-time/zoned';
import {
  getNumberFieldValue,
  isInvalidNumberValue,
  parseNumber,
} from '$lib/services/contents/fields/number/helpers';
import { getEmptyOptionValue, getOptionValue } from '$lib/services/contents/fields/select/helpers';

/**
 * @import {
 * DateTimePropertyField,
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import {
 * ColorField,
 * DateTimeField,
 * Field,
 * FieldKeyPath,
 * NumberField,
 * SelectField,
 * } from '$lib/types/public';
 */

/**
 * Types of the fields the AI Assistant can change. A List field only if its items are text.
 */
export const EDITABLE_FIELD_TYPES = [
  'boolean',
  'color',
  'datetime',
  'list',
  'markdown',
  'number',
  'richtext',
  'select',
  'string',
  'text',
];

/**
 * Convert text written by the model.
 * @param {any} value Value.
 * @param {EntryDraft} draft Entry draft.
 * @returns {string | undefined} Text, or `undefined` if the value isn’t text.
 */
const convertText = (value, draft) =>
  typeof value === 'string' || typeof value === 'number'
    ? restoreFileURLs(String(value), draft)
    : undefined;

/**
 * Convert the value of a DateTime field to the format the field is stored in, as its editor does.
 * @param {any} value Value.
 * @param {DateTimeField} fieldConfig Field configuration.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {string | undefined} Value, or `undefined` if it isn’t a date.
 */
const convertDateTime = (value, fieldConfig, locale) => {
  if (typeof value !== 'string') {
    return undefined;
  }

  if (!value) {
    return '';
  }

  const { singleCustomTimeZone: timeZone, dateOnly, timeOnly } = parseDateTimeConfig(fieldConfig);
  const inputValue = getInputValue({ currentValue: value, fieldConfig, timeZone, locale });

  // A date like `2026-13-01` is taken as written
  if (
    !inputValue ||
    ((dateOnly || timeOnly) &&
      Number.isNaN(Date.parse(dateOnly ? inputValue : `1970-01-01T${inputValue}`)))
  ) {
    return undefined;
  }

  return getDateTimeValue({ inputValue, currentValue: '', fieldConfig, timeZone, locale });
};

/**
 * Convert the value of a Select field to that of one of the options, whose type the model may have
 * got wrong.
 * @param {any} value Value.
 * @param {SelectField} fieldConfig Field configuration.
 * @returns {{ value: any } | undefined} Value, or `undefined` if there’s no such option.
 */
const convertOption = (value, { options }) => {
  const values = options.map(getOptionValue);
  const index = values.findIndex((v) => v === value);

  const matchedIndex =
    index > -1 ? index : values.findIndex((v) => v !== null && String(v) === String(value));

  return matchedIndex > -1 ? { value: values[matchedIndex] } : undefined;
};

/**
 * Convert a value written by the model to the field’s own type.
 * @param {object} args Arguments.
 * @param {any} args.value Value.
 * @param {Field} args.field Field, which the AI Assistant can change.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {any} Value, or `undefined` if it doesn’t suit the field.
 */
export const convertValue = ({ value, field, locale, draft, keyPath, valueMap }) => {
  const { widget = 'string' } = field;
  const dateTimeProperty = getDateTimeProperty(field);

  if (dateTimeProperty === 'timezone') {
    const { timeZoneField } = getDateTimeSubFields(
      getDateTimeParentField({ draft, keyPath, valueMap }),
    );

    return matchTimeZone(/** @type {DateTimePropertyField} */ (timeZoneField), value);
  }

  if (widget === 'boolean') {
    return typeof value === 'boolean' ? value : undefined;
  }

  if (widget === 'number') {
    const fieldConfig = /** @type {NumberField} */ (field);

    if (value === null || value === '') {
      return getNumberFieldValue({ inputValue: undefined, fieldConfig });
    }

    const number = parseNumber(value);

    return Number.isNaN(number) || isInvalidNumberValue(number, fieldConfig)
      ? undefined
      : getNumberFieldValue({ inputValue: number, fieldConfig });
  }

  if (widget === 'datetime') {
    const dateTimeField = /** @type {DateTimeField} */ (field);

    return convertDateTime(
      value,
      dateTimeProperty === 'datetime'
        ? getZonedFieldConfig(
            dateTimeField,
            getDateTimeZoneForEdit({
              draft,
              field: /** @type {DateTimePropertyField} */ (/** @type {unknown} */ (field)),
              keyPath,
              valueMap,
            }),
          )
        : dateTimeField,
      locale,
    );
  }

  if (widget === 'color') {
    const parts = parseColorFieldValue(value);
    const { enableAlpha } = /** @type {ColorField} */ (field);

    return value === '' ? '' : parts && getColorFieldValue({ ...parts, enableAlpha });
  }

  if (widget === 'select') {
    const fieldConfig = /** @type {SelectField} */ (field);

    if (isFieldMultiple(field)) {
      const options = Array.isArray(value)
        ? value.map((item) => convertOption(item, fieldConfig))
        : [undefined];

      return options.every((option) => !!option)
        ? options.map((option) => option.value)
        : undefined;
    }

    const option = convertOption(value, fieldConfig);

    return option || (value !== null && value !== '')
      ? option?.value
      : getEmptyOptionValue(getOptionValue(fieldConfig.options[0]));
  }

  if (widget === 'list') {
    const items = Array.isArray(value)
      ? value.map((item) => convertText(item, draft))
      : [undefined];

    return items.every((item) => item !== undefined)
      ? items.map((item) => item.trim()).filter(Boolean)
      : undefined;
  }

  return convertText(value, draft);
};
