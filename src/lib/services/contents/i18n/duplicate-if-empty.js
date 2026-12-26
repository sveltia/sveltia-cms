import { isFieldMultiple } from '$lib/services/contents/entry/fields';
import { getParentKeyPath } from '$lib/services/contents/entry/key-paths';
import { getCodeKeys } from '$lib/services/contents/fields/code/helpers';
import { getLocalizedFieldValue } from '$lib/services/contents/fields/locale';
import { isValueEmpty } from '$lib/services/utils/object';

/**
 * @import { CodeField, Field, FieldKeyPath } from '$lib/types/public';
 * @import { FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 */

/**
 * Field types supporting the `duplicate_if_empty` i18n strategy: those holding a single, simple
 * value. A File, Image, Video, Relation or Select field only supports it when it doesn’t accept
 * multiple values.
 */
export const DUPLICATE_IF_EMPTY_FIELD_TYPES = [
  'code',
  'datetime',
  'file',
  'image',
  'markdown',
  'number',
  'relation',
  'richtext',
  'select',
  'string',
  'text',
  'video',
];

/**
 * Check if the given field uses the `duplicate_if_empty` i18n strategy, which copies the default
 * locale’s value to the other locales where the value is empty, while leaving it editable there.
 * The strategy only applies to the field types listed in {@link DUPLICATE_IF_EMPTY_FIELD_TYPES};
 * any other field with the option works like a translatable field.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/120
 */
export const isDuplicateIfEmptyField = (fieldConfig) =>
  fieldConfig.i18n === 'duplicate_if_empty' &&
  DUPLICATE_IF_EMPTY_FIELD_TYPES.includes(fieldConfig.widget ?? 'string') &&
  !isFieldMultiple(fieldConfig);

/**
 * Get the key path holding the main value of the given field, which tells whether the field is
 * empty. That’s the field’s own key path, except for a Code field that outputs the language along
 * with the code, whose value is an object holding the code under a key of its own.
 * @param {Field} fieldConfig Field configuration.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @returns {FieldKeyPath} Key path.
 */
export const getMainValueKeyPath = (fieldConfig, keyPath) => {
  if (fieldConfig.widget !== 'code') {
    return keyPath;
  }

  const keys = getCodeKeys(/** @type {CodeField} */ (fieldConfig));

  return keys ? `${keyPath}.${keys.code}` : keyPath;
};

/**
 * Get the key path of the value that makes up one value with the given field’s: the time zone of a
 * date with the `fields` option, or the date of such a time zone. The two are copied together.
 * @param {Field} fieldConfig Field configuration.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @returns {FieldKeyPath | undefined} Key path, or `undefined` if the value stands on its own.
 */
export const getPairedKeyPath = (fieldConfig, keyPath) => {
  const { _timeZoneName, _dateTimeName } = /** @type {Record<string, any>} */ (fieldConfig);
  const name = _timeZoneName ?? _dateTimeName;

  return name === undefined ? undefined : `${getParentKeyPath(keyPath)}.${name}`;
};

/**
 * Check if the given field is empty in the given locale’s content, so that the default locale’s
 * value takes its place. A date and its time zone are empty only if both are.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content of a locale.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @returns {boolean} Result.
 */
export const isFieldEmpty = ({ content, fieldConfig, keyPath }) =>
  [getMainValueKeyPath(fieldConfig, keyPath), getPairedKeyPath(fieldConfig, keyPath)].every(
    (path) => path === undefined || isValueEmpty(content[path]),
  );

/**
 * Find the field using the `duplicate_if_empty` i18n strategy that the given key path belongs to.
 * That’s the field at the key path, or, for a Code field that outputs the language along with the
 * code, the field above the `code` or `lang` key.
 * @param {FieldKeyPath} keyPath Key path of the value.
 * @param {(keyPath: FieldKeyPath) => Field | undefined} getFieldConfig Function to look up the
 * field configuration for a key path.
 * @returns {{ fieldConfig: Field, fieldKeyPath: FieldKeyPath } | undefined} Field and its key path,
 * or `undefined` if the key path doesn’t belong to such a field.
 */
export const findDuplicateIfEmptyField = (keyPath, getFieldConfig) => {
  const fieldConfig = getFieldConfig(keyPath);

  if (fieldConfig) {
    return isDuplicateIfEmptyField(fieldConfig)
      ? { fieldConfig, fieldKeyPath: keyPath }
      : undefined;
  }

  const index = keyPath.lastIndexOf('.');

  if (index < 0) {
    return undefined;
  }

  const fieldKeyPath = keyPath.slice(0, index);
  const parentFieldConfig = getFieldConfig(fieldKeyPath);

  return parentFieldConfig?.widget === 'code' &&
    isDuplicateIfEmptyField(parentFieldConfig) &&
    getMainValueKeyPath(parentFieldConfig, fieldKeyPath) !== fieldKeyPath
    ? { fieldConfig: parentFieldConfig, fieldKeyPath }
    : undefined;
};

/**
 * A value to be checked by {@link followsDefaultLocale}.
 * @typedef {object} FollowedValue
 * @property {Field} fieldConfig Field configuration.
 * @property {any} targetValue Current main value in the target locale.
 * @property {any} previousValue Main value in the default locale before the change.
 */

/**
 * Check if a locale follows the default locale for a `duplicate_if_empty` field, i.e. Its value is
 * empty or still the one copied from the default locale before the value was changed there. Such a
 * locale gets the new value of the default locale, while a value of its own is left alone. A date
 * and its time zone are one value, so both have to be empty, or still the ones copied.
 * @param {FollowedValue & { paired?: FollowedValue, sourceLocale: InternalLocaleCode,
 * targetLocale: InternalLocaleCode }} args Arguments. `sourceLocale` is the default locale, and
 * `paired` the other one of a date and its time zone.
 * @returns {boolean} Result.
 */
export const followsDefaultLocale = ({
  fieldConfig,
  targetValue,
  previousValue,
  paired,
  sourceLocale,
  targetLocale,
}) => {
  const values = [{ fieldConfig, targetValue, previousValue }, ...(paired ? [paired] : [])];

  return (
    values.every((value) => isValueEmpty(value.targetValue)) ||
    values.every(
      (value) =>
        (isValueEmpty(value.targetValue) && isValueEmpty(value.previousValue)) ||
        value.targetValue ===
          getLocalizedFieldValue({
            fieldConfig: value.fieldConfig,
            value: value.previousValue,
            sourceLocale,
            targetLocale,
          }),
    )
  );
};
