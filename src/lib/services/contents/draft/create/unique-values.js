import { getField } from '$lib/services/contents/entry/fields';
import { hasUuidTag } from '$lib/services/contents/fields/compute/helpers';
import { getDefaultValueMap as getHiddenFieldDefaultValueMap } from '$lib/services/contents/fields/hidden/defaults';
import { getInitialValue } from '$lib/services/contents/fields/uuid/helpers';
import { isFieldTranslatable } from '$lib/services/contents/i18n/fields';
import { isDuplicatedField, isFieldInLocale } from '$lib/services/contents/i18n/shared-values';

/**
 * @import {
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * LocaleContentMap,
 * } from '$lib/types/private';
 * @import { ComputeField, Field, FieldKeyPath, UuidField } from '$lib/types/public';
 */

/**
 * Types of the fields whose values are unique to an entry or list item, and renewed when it’s
 * duplicated. See {@link getRenewedUniqueValue}.
 * @type {string[]}
 */
export const UNIQUE_VALUE_FIELD_TYPES = ['uuid', 'compute', 'hidden'];

/**
 * Get a new value for the given field of a duplicated entry or list item, so the duplicate doesn’t
 * share the values unique to its source: a UUID field gets a new UUID, unless it’s empty, which is
 * filled in later as with a new entry or item; a Compute field with a UUID tag is cleared, as it
 * keeps the UUIDs found in its current value when it’s resolved again; and a Hidden field gets its
 * default value again, which can hold a UUID tag as well. Any other field keeps its value.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {any} [args.value] Current value.
 * @param {InternalLocaleCode} args.locale Locale of the value.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @returns {any} New value.
 */
export const getRenewedUniqueValue = ({ fieldConfig, keyPath, value, locale, defaultLocale }) => {
  const { widget: fieldType } = fieldConfig;

  if (fieldType === 'uuid') {
    return value ? getInitialValue(/** @type {UuidField} */ (fieldConfig)) : value;
  }

  if (fieldType === 'compute') {
    return hasUuidTag(/** @type {ComputeField} */ (fieldConfig).value) ? '' : value;
  }

  if (fieldType === 'hidden') {
    return getHiddenFieldDefaultValueMap({ fieldConfig, keyPath, locale, defaultLocale })[keyPath];
  }

  return value;
};

/**
 * Regular expression to match the key path of the innermost list item a field belongs to, e.g.
 * `blocks.0` for `blocks.0.meta.id`.
 */
const LIST_ITEM_KEY_PATH_REGEX = /^.*\.\d+(?=\.)/;

/**
 * Get the key path of every object and list item the given key path belongs to, e.g. `blocks`,
 * `blocks.0` and `blocks.0.meta` for `blocks.0.meta.id`.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {FieldKeyPath[]} Key paths.
 */
const getAncestorKeyPaths = (keyPath) => {
  const segments = keyPath.split('.').slice(0, -1);

  return segments.map((_segment, index) => segments.slice(0, index + 1).join('.'));
};

/**
 * Give the fields of the given type that hold the same value in every locale, with the `duplicate`
 * or `sync` i18n strategy of their own or along with an ancestor, the default locale’s value in the
 * other locales. A field nested in a duplicated List or Object field isn’t among a locale’s default
 * values unless it has an `i18n` option of its own, so it’s added there, as long as the locale has
 * the object and list item it belongs to.
 * @param {object} args Arguments.
 * @param {LocaleContentMap} args.contentMap Flattened content of each locale, modified in place.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} args.getFieldArgs Arguments for
 * {@link getField}, except the key path and value map.
 * @param {string} args.fieldType Field type.
 * @param {boolean} [args.overwrite] Whether to replace a value the locale already has.
 */
const copyDuplicatedValues = ({
  contentMap,
  defaultLocale,
  getFieldArgs: baseGetFieldArgs,
  fieldType,
  overwrite = false,
}) => {
  const defaultContent = contentMap[defaultLocale];

  if (!defaultContent) {
    return;
  }

  Object.entries(defaultContent).forEach(([keyPath, value]) => {
    const getFieldArgs = { ...baseGetFieldArgs, keyPath, valueMap: defaultContent };
    const fieldConfig = getField(getFieldArgs);

    if (fieldConfig?.widget !== fieldType || !isDuplicatedField({ fieldConfig, getFieldArgs })) {
      return;
    }

    const listItemKeyPath = keyPath.match(LIST_ITEM_KEY_PATH_REGEX)?.[0];

    /**
     * Check if the field, which has no value in the given locale yet, can be added there.
     * @param {InternalLocaleCode} locale Locale.
     * @param {FlattenedEntryContent} content Content of the locale.
     * @returns {boolean} Result.
     */
    const canAdd = (locale, content) =>
      isFieldInLocale({ getFieldArgs, locale, defaultLocale, keyPath }) &&
      // A `null` value means the optional object is collapsed
      !getAncestorKeyPaths(keyPath).some((_keyPath) => content[_keyPath] === null) &&
      (!listItemKeyPath ||
        Object.keys(content).some((key) => key.startsWith(`${listItemKeyPath}.`)));

    Object.entries(contentMap).forEach(([locale, content]) => {
      if (
        locale !== defaultLocale &&
        // A variable type object or list item may be of another type in the other locale
        getField({ ...getFieldArgs, valueMap: content }) === fieldConfig &&
        (keyPath in content ? overwrite || !content[keyPath] : canAdd(locale, content))
      ) {
        content[keyPath] = structuredClone(value);
      }
    });
  });
};

/**
 * Fill in the empty UUID fields of a new entry draft, so that every UUID is in place as soon as the
 * draft is created, whether or not the field is ever rendered in the editor. The default locale and
 * any locale where the field is translatable get a UUID of their own, while a duplicated field,
 * including one nested in a List or Object field with the `duplicate` i18n strategy, takes the
 * default locale’s value, as the default values of each locale are created separately. A value
 * that is already there, e.g. a dynamic default value, is kept.
 * @param {object} args Arguments.
 * @param {LocaleContentMap} args.contentMap Flattened content of each locale, modified in place.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} args.getFieldArgs Arguments for
 * {@link getField}, except the key path and value map.
 */
export const fillUuidValues = ({ contentMap, defaultLocale, getFieldArgs }) => {
  Object.entries(contentMap).forEach(([locale, content]) => {
    Object.keys(content).forEach((keyPath) => {
      const fieldConfig = getField({ ...getFieldArgs, keyPath, valueMap: content });

      if (
        fieldConfig?.widget === 'uuid' &&
        !content[keyPath] &&
        (locale === defaultLocale || isFieldTranslatable(fieldConfig.i18n))
      ) {
        content[keyPath] = getInitialValue(/** @type {UuidField} */ (fieldConfig));
      }
    });
  });

  copyDuplicatedValues({ contentMap, defaultLocale, getFieldArgs, fieldType: 'uuid' });
};

/**
 * Give the duplicated Hidden fields the default locale’s value in the other locales of a new entry
 * draft. The default values of each locale are created separately, so a default value like
 * `{{uuid}}` would otherwise differ from one locale to another, just like the value of a UUID
 * field, which {@link fillUuidValues} takes care of.
 * @param {object} args Arguments. See {@link fillUuidValues}.
 * @param {LocaleContentMap} args.contentMap Flattened content of each locale, modified in place.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} args.getFieldArgs Arguments for
 * {@link getField}, except the key path and value map.
 */
export const fillDuplicatedHiddenValues = (args) => {
  copyDuplicatedValues({ ...args, fieldType: 'hidden', overwrite: true });
};
