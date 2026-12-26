/**
 * Changes the AI Assistant makes to a DateTime field with the `fields` option, whose date and time
 * zone are written together.
 */

import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import {
  getAncestorKeyPaths,
  getParentKeyPath,
  hasObject,
} from '$lib/services/contents/entry/key-paths';
import {
  getInputTimeZone,
  setDateTimeValue,
  setTimeZone,
} from '$lib/services/contents/fields/date-time/draft';
import {
  getDateTimeProperty,
  getDateTimeSubFields,
  getTimeZoneKeyPath,
} from '$lib/services/contents/fields/date-time/properties';
import { changeTimeZone } from '$lib/services/contents/fields/date-time/zoned';

/**
 * @import {
 * DateTimePropertyField,
 * EntryDraft,
 * ExpandedDateTimeField,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 * @import { AssistantEdit } from '$lib/services/contents/editor/assistant/edits';
 */

/**
 * What goes with a change to the date or time zone of a DateTime field.
 * @typedef {object} DateTimeInfo
 * @property {boolean} isDate Whether the date is changed, rather than the time zone.
 * @property {FieldKeyPath} objectKeyPath Key path of the DateTime field.
 * @property {FieldKeyPath} [otherKeyPath] Key path of the other one of the date and the time zone.
 * It’s left out for a date without a time zone.
 * @property {ExpandedDateTimeField} fieldConfig Configuration of the DateTime field.
 */

/**
 * Get the DateTime field with the `fields` option holding the subfield at the given key path.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FieldKeyPath} args.keyPath Key path of the subfield.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {ExpandedDateTimeField} Field configuration.
 */
export const getDateTimeParentField = ({ draft, keyPath, valueMap }) =>
  /** @type {ExpandedDateTimeField} */ (
    getField(
      getDraftFieldArgs(draft, {
        keyPath: getParentKeyPath(keyPath),
        valueMap,
      }),
    )
  );

/**
 * Get the time zone a date written by the model is in, for a date with a time zone next to it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {DateTimePropertyField} args.field Subfield holding the date.
 * @param {FieldKeyPath} args.keyPath Key path of the date.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {string | undefined} Time zone, if the date is in one.
 */
export const getDateTimeZoneForEdit = ({ draft, field, keyPath, valueMap }) =>
  field._timeZoneName === undefined
    ? undefined
    : getInputTimeZone({
        fieldConfig: getDateTimeParentField({ draft, keyPath, valueMap }),
        value: valueMap[keyPath],
        storedZone: valueMap[/** @type {FieldKeyPath} */ (getTimeZoneKeyPath(field, keyPath))],
      });

/**
 * Check whether the object missing around a field is added along with the field: that of a DateTime
 * field with the `fields` option, whose date editor has no button to add it, for the date. It has
 * to be removed, or be a top-level one left unset, with everything holding it there.
 * @param {object} args Arguments.
 * @param {Field} args.field Field.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {FieldKeyPath} args.missingKeyPath Key path of the innermost missing object or list item.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {boolean} Result.
 */
export const isAddedWithDate = ({ field, keyPath, missingKeyPath, valueMap }) => {
  const objectKeyPath = getParentKeyPath(keyPath);

  return (
    getDateTimeProperty(field) === 'datetime' &&
    missingKeyPath === objectKeyPath &&
    (valueMap[objectKeyPath] === null || !objectKeyPath.includes('.')) &&
    getAncestorKeyPaths(objectKeyPath).every((path) => hasObject(valueMap, path))
  );
};

/**
 * Check whether a field is the time zone of a date that keeps it from being changed: there’s no
 * zone without a date, and changing the zone of a read-only date would rewrite the date.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Field} args.field Field.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {boolean} Result.
 */
export const isLockedTimeZone = ({ draft, field, keyPath, valueMap }) => {
  if (getDateTimeProperty(field) !== 'timezone') {
    return false;
  }

  const { dateTimeField } = getDateTimeSubFields(
    getDateTimeParentField({ draft, keyPath, valueMap }),
  );

  return (
    /** @type {{ readonly?: boolean }} */ (dateTimeField).readonly === true ||
    !valueMap[`${getParentKeyPath(keyPath)}.${dateTimeField.name}`]
  );
};

/**
 * Get what goes with a change to a DateTime field with a time zone: the date and the zone are
 * written together.
 * @param {EntryDraft} draft Entry draft.
 * @param {Field} field Field being changed.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @param {FlattenedEntryContent} valueMap Values in the locale.
 * @returns {DateTimeInfo | undefined} Info, or `undefined` for any other field.
 */
export const getDateTimeInfo = (draft, field, keyPath, valueMap) => {
  const property = getDateTimeProperty(field);

  if (!property) {
    return undefined;
  }

  const fieldConfig = getDateTimeParentField({ draft, keyPath, valueMap });
  const { dateTimeField, timeZoneField } = getDateTimeSubFields(fieldConfig);
  const objectKeyPath = getParentKeyPath(keyPath);
  const isDate = property === 'datetime';
  const other = isDate ? timeZoneField : dateTimeField;
  const otherKeyPath = other ? `${objectKeyPath}.${other.name}` : undefined;

  return { isDate, objectKeyPath, otherKeyPath, fieldConfig };
};

/**
 * Write a new date or time zone to the entry draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the date or time zone.
 * @param {any} args.field Subfield holding the date or time zone.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @param {DateTimeInfo} args.dateTime What goes with the change.
 * @param {string} args.value New date or time zone.
 */
export const applyDateTimeEdit = ({
  draft,
  locale,
  keyPath,
  field,
  valueMap,
  dateTime: { isDate, objectKeyPath, fieldConfig },
  value,
}) => {
  const target = { draft, locale, keyPath: objectKeyPath, fieldConfig };

  if (isDate) {
    const timeZone = getDateTimeZoneForEdit({ draft, field, keyPath, valueMap });

    setDateTimeValue({ ...target, value, timeZone });
  } else {
    setTimeZone({ ...target, timeZone: value });
  }
};

/**
 * Undo a change to a date or time zone that can’t be undone by only restoring the values replaced:
 * one that has removed the object holding them, or one after which the user has changed the other
 * one of the two.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {AssistantEdit} args.edit Change.
 * @param {DateTimeInfo} args.dateTime What goes with the change.
 * @param {FlattenedEntryContent} args.previous Values the change has replaced.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {boolean} Whether the change has been undone. Otherwise, the values are to be restored.
 */
export const undoDateTimeEdit = ({ draft, edit, dateTime, previous, valueMap }) => {
  const { locale, keyPath, addedObject, removedObject, otherApplied } = edit;
  const { isDate, objectKeyPath, otherKeyPath, fieldConfig } = dateTime;
  const target = { draft, locale, keyPath: objectKeyPath, fieldConfig };

  // Add back the object removed along with the date, as when a date is entered, which also takes
  // care of the other locales
  if (removedObject && !hasObject(valueMap, objectKeyPath)) {
    setDateTimeValue({ ...target, value: previous[keyPath] });

    if (otherKeyPath) {
      // A date saved without a time zone gets none
      draft.currentValues[locale][otherKeyPath] = previous[otherKeyPath] ?? '';
      draft.currentValues[locale][keyPath] = previous[keyPath];
    }

    return true;
  }

  // An object added by the change goes as a whole, as a zone without a date isn’t kept
  if (
    addedObject ||
    !otherKeyPath ||
    !Object.hasOwn(valueMap, otherKeyPath) ||
    valueMap[otherKeyPath] === otherApplied
  ) {
    return false;
  }

  // The user’s change to the other one is kept, and this one is undone in its terms
  if (isDate) {
    draft.currentValues[locale][keyPath] = changeTimeZone({
      value: previous[keyPath] ?? '',
      fieldConfig: /** @type {any} */ (getDateTimeSubFields(fieldConfig).dateTimeField),
      oldTimeZone: previous[otherKeyPath],
      newTimeZone: valueMap[otherKeyPath],
      locale,
    });
  } else {
    setTimeZone({ ...target, timeZone: previous[keyPath] ?? '' });
  }

  return true;
};
