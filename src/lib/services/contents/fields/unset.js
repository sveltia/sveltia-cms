import { cmsConfig } from '$lib/services/config';
import { isRealKey } from '$lib/services/contents/draft';
import { getField, isFieldRequired } from '$lib/services/contents/entry/fields';
import {
  getAncestorKeyPaths,
  getKeysByPrefix,
  hasKeyPath,
} from '$lib/services/contents/entry/key-paths';
import { isAutoFilledField } from '$lib/services/contents/fields/auto-filled';
import { getImageProperty } from '$lib/services/contents/fields/image/properties';
import { isFieldI18nDisabled, isFieldMirrored } from '$lib/services/contents/i18n/fields';

/**
 * @import { FlattenedEntryContent, GetFieldArgs, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * A key path ending with a list index. An item of a List field can’t be left unset, only removed.
 */
const LIST_ITEM_KEY_PATH_REGEX = /\.\d+$/;

/**
 * Check whether a field is left out of the entry whenever it’s empty, so leaving it unset would
 * make no difference. That’s an empty property of an SEO field, except a boolean, whose `false` is
 * saved. The SEO field as a whole is marked the same way, but it can be left unset to be hidden
 * with the `on_demand` option.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
const isAlwaysOmittedWhenEmpty = (fieldConfig) => {
  const {
    _omitEmpty: omitEmpty,
    _seoFields: seoFields,
    on_demand: onDemand,
  } = /** @type {{ _omitEmpty?: boolean, _seoFields?: unknown, on_demand?: boolean }} */ (
    fieldConfig
  );

  return !!omitEmpty && fieldConfig.widget !== 'boolean' && !(seoFields && onDemand);
};

/**
 * Check whether the `output.unset_optional_fields` option is enabled.
 * @returns {boolean} Result.
 */
export const isUnsetOptionEnabled = () => !!cmsConfig.current?.output?.unset_optional_fields;

/**
 * Check whether a field can be left unset, without a property in the entry, with the
 * `output.unset_optional_fields` option. That’s the case for an optional field whose value the user
 * enters.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {InternalLocaleCode} args.locale Locale.
 * @returns {boolean} Result.
 */
export const isFieldUnsettable = ({ fieldConfig, keyPath, locale }) =>
  isUnsetOptionEnabled() &&
  !isAutoFilledField(fieldConfig) &&
  // The source of an image with other properties is left empty rather than unset, as the
  // properties are only required along with an image. The image as a whole can be unset
  getImageProperty(fieldConfig) !== 'src' &&
  !LIST_ITEM_KEY_PATH_REGEX.test(keyPath) &&
  !isAlwaysOmittedWhenEmpty(fieldConfig) &&
  !isFieldRequired({ fieldConfig, locale });

/**
 * Check whether an object or list item without any value needs an empty one to show that it’s
 * there: the locale has to have something to edit in it.
 * @param {object} args Arguments.
 * @param {Field[]} [args.subFields] Subfields of the object or item.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @returns {boolean} Result.
 */
export const needsEmptyObject = ({ subFields = [], locale, defaultLocale }) =>
  isUnsetOptionEnabled() &&
  (locale === defaultLocale || subFields.some(({ i18n = false }) => !isFieldI18nDisabled(i18n)));

/**
 * Check whether a field has no value at all, neither at its own key path nor below it.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {FieldKeyPath} keyPath Field key path.
 * @returns {boolean} Result.
 */
export const isFieldUnset = (valueMap, keyPath) =>
  !(Object.hasOwn(valueMap, keyPath) && isRealKey(valueMap, keyPath)) &&
  // The keys are scanned rather than looked up in the index, as a draft is changed in place
  !getKeysByPrefix(valueMap, `${keyPath}.`, { live: true }).some((key) => isRealKey(valueMap, key));

/**
 * Check whether a field that can be left unset has been.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {FlattenedEntryContent} args.valueMap Flattened entry content.
 * @returns {boolean} Result.
 */
export const isFieldLeftUnset = ({ fieldConfig, keyPath, locale, valueMap }) =>
  isFieldUnsettable({ fieldConfig, keyPath, locale }) && isFieldUnset(valueMap, keyPath);

/**
 * With the `output.unset_optional_fields` option, store an empty object for an object or list item
 * that has no value left, so it isn’t removed along with its last field.
 * @param {FlattenedEntryContent} valueMap Flattened entry content, modified in place.
 * @param {FieldKeyPath} keyPath Key path of the object or list item.
 */
export const keepEmptyObject = (valueMap, keyPath) => {
  if (isUnsetOptionEnabled() && isFieldUnset(valueMap, keyPath)) {
    valueMap[keyPath] = {};
  }
};

/**
 * Check whether a field belongs to an object that has been left unset, so writing a value to it
 * would add the object. An object that isn’t added, holding `null`, is not one.
 * @param {object} args Arguments.
 * @param {GetFieldArgs} args.getFieldArgs Arguments for the `getField()` function, including the
 * key path of the field.
 * @param {FlattenedEntryContent} args.valueMap Flattened entry content.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {boolean} [args.exceptMirrored] Whether to leave out an object that holds the same value
 * in every locale, which is added to them along with the value.
 * @returns {boolean} Result.
 */
export const isInUnsetObject = ({ getFieldArgs, valueMap, locale, exceptMirrored = false }) => {
  if (!isUnsetOptionEnabled()) {
    return false;
  }

  /** @type {Field['i18n']} */
  let i18n;

  return getAncestorKeyPaths(getFieldArgs.keyPath).some((keyPath) => {
    const fieldConfig = getField({ ...getFieldArgs, keyPath, valueMap });

    // An object without the option of its own is mirrored along with its ancestor
    i18n = fieldConfig?.i18n ?? i18n;

    return (
      fieldConfig?.widget === 'object' &&
      !hasKeyPath(valueMap, keyPath) &&
      !(exceptMirrored && isFieldMirrored(i18n)) &&
      isFieldUnsettable({ fieldConfig, keyPath, locale })
    );
  });
};
