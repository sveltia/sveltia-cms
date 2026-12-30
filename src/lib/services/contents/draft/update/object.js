import { toRaw } from '@sveltia/utils/object';

import { suspendAutoDuplication } from '$lib/services/contents/draft';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { clearHeldValues } from '$lib/services/contents/draft/held-values';
import {
  copyDefaultLocaleValues,
  forEachTargetLocale,
} from '$lib/services/contents/draft/update/locale';
import { getKeysByPrefix, isKeyPathWithin } from '$lib/services/contents/entry/key-paths';
import { keepEmptyObject } from '$lib/services/contents/fields/unset';

/**
 * @import {
 * DraftValueStoreKey,
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * RemovedObjectValues,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * ObjectField,
 * ObjectFieldWithSubFields,
 * ObjectFieldWithTypes,
 * } from '$lib/types/public';
 */

/**
 * Add the subfields of an Object field to the entry draft, populated with their default values. For
 * a field with variable types, the type is written first and the subfields of that type are added.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {DraftValueStoreKey} [args.valueStoreKey] Key to store the values in {@link EntryDraft}.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {FieldKeyPath} args.keyPath Key path of the Object field.
 * @param {ObjectField} args.fieldConfig Field configuration.
 * @param {string} [args.type] Variable type name. `undefined` if the field doesn’t have variable
 * types.
 */
export const addObjectFields = ({
  draft,
  valueStoreKey = 'currentValues',
  locale,
  keyPath,
  fieldConfig,
  type,
}) => {
  const { i18n = false } = fieldConfig;
  const { types, typeKey = 'type' } = /** @type {ObjectFieldWithTypes} */ (fieldConfig);
  const { fields } = /** @type {ObjectFieldWithSubFields} */ (fieldConfig);
  const valueStore = draft[valueStoreKey];
  /** @type {Field[]} */
  const subFields = (type ? types?.find(({ name }) => name === type)?.fields : fields) ?? [];
  const { defaultLocale } = draft;

  /**
   * Get the default values of the subfields.
   * @param {{ locale: InternalLocaleCode, defaultLocale: InternalLocaleCode }} locales Locales.
   * @returns {FlattenedEntryContent} Values.
   */
  const getSubFieldDefaults = (locales) =>
    Object.fromEntries(
      Object.entries(
        getDefaultValues({
          fields: subFields,
          ...locales,
          // A component’s values are all written to the document
          allowUnset: valueStoreKey === 'currentValues',
        }),
      ).map(([key, value]) => [`${keyPath}.${key}`, value]),
    );

  // A rich text editor component’s values live in the document of the locale they’re edited in, so
  // its subfields get their defaults in every locale, with nothing to copy from the default locale,
  // unlike an entry field
  const componentValues =
    valueStoreKey === 'extraValues'
      ? getSubFieldDefaults({ locale, defaultLocale: locale })
      : undefined;

  /**
   * Get the values of the new object in the given locale. A subfield can have an `i18n` option
   * different from the object’s, e.g. `false`, so each locale has values of its own.
   * @param {InternalLocaleCode} targetLocale Target locale.
   * @returns {FlattenedEntryContent} Values.
   * @see https://github.com/sveltia/sveltia-cms/issues/1230
   */
  const getNewValues = (targetLocale) => {
    const content = getSubFieldDefaults({ locale: targetLocale, defaultLocale });

    return targetLocale === defaultLocale
      ? content
      : copyDefaultLocaleValues({
          draft,
          content,
          targetLanguage: targetLocale,
          keyPathPrefix: keyPath,
        });
  };

  // The default locale comes first, which the values of the other locales are copied from
  forEachTargetLocale({ valueStore, locale, i18n, draft, keyPath }, (valueMap, targetLocale) => {
    // The type has to be there first, as the subfields are resolved from it
    if (type) {
      valueMap[`${keyPath}.${typeKey}`] = type;
    }

    const newValueMap = componentValues ?? getNewValues(targetLocale);
    const existingKeys = Object.keys(valueMap).filter((key) => key.startsWith(`${keyPath}.`));

    // A locale may already hold the object, so leave out the `null` or placeholder of a nested
    // object or list that has values there, which would be lost on save, and the values of one
    // that has been left empty there
    const newValues = Object.fromEntries(
      Object.entries(newValueMap).filter(
        ([key]) =>
          !existingKeys.some(
            (existingKey) => isKeyPathWithin(existingKey, key) || isKeyPathWithin(key, existingKey),
          ),
      ),
    );

    // Apply the new values through the Proxy, keeping any value already there
    Object.assign(valueMap, toRaw({ ...newValues, ...valueMap }));

    // Disable validation
    delete valueMap[keyPath];

    // Every subfield can be left unset, so keep the object with an empty one
    keepEmptyObject(valueMap, keyPath);
  });
};

/**
 * Remove the subfields of an Object field from the entry draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {DraftValueStoreKey} [args.valueStoreKey] Key to store the values in {@link EntryDraft}.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {FieldKeyPath} args.keyPath Key path of the Object field.
 * @param {ObjectField} args.fieldConfig Field configuration.
 * @returns {RemovedObjectValues} Removed values, so they can be put back with
 * {@link restoreObjectFields}. They’re keyed by their key path relative to the object’s, as the
 * object may have moved by then, e.g. along with a list item.
 */
export const removeObjectFields = ({
  draft,
  valueStoreKey = 'currentValues',
  locale,
  keyPath,
  fieldConfig,
}) => {
  const { i18n = false } = fieldConfig;
  /** @type {RemovedObjectValues} */
  const removedValues = {};

  forEachTargetLocale(
    { valueStore: draft[valueStoreKey], locale, i18n, draft, keyPath },
    (valueMap, targetLocale) => {
      /** @type {Record<FieldKeyPath, any>} */
      const values = {};

      // Assign `null` before deleting each property, so the draft proxy can revalidate the field.
      // The value map is the draft’s live map, which is mutated right below, so its key paths have
      // to be read as they are right now
      getKeysByPrefix(valueMap, `${keyPath}.`, { live: true }).forEach((_keyPath) => {
        values[_keyPath.slice(keyPath.length)] = toRaw(valueMap[_keyPath]);
        valueMap[_keyPath] = null;
        delete valueMap[_keyPath];
      });

      // A subfield left unset can have a change held back as well
      clearHeldValues(draft, targetLocale, keyPath);

      removedValues[targetLocale] = values;
      // Enable validation
      valueMap[keyPath] = null;
    },
  );

  return removedValues;
};

/**
 * Put back the subfields of an Object field removed with {@link removeObjectFields}, in the locales
 * they were removed from, under the object’s current key path.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {DraftValueStoreKey} [args.valueStoreKey] Key to store the values in {@link EntryDraft}.
 * @param {FieldKeyPath} args.keyPath Key path of the Object field.
 * @param {RemovedObjectValues} args.removedValues Removed values.
 */
export const restoreObjectFields = ({
  draft,
  valueStoreKey = 'currentValues',
  keyPath,
  removedValues,
}) => {
  // Avoid triggering the Proxy’s i18n duplication strategy for descendant fields, as the values are
  // put back in each locale they were removed from
  suspendAutoDuplication(() => {
    Object.entries(removedValues).forEach(([locale, values]) => {
      const valueMap = draft[valueStoreKey][locale];

      // The locale may have been disabled since
      if (!valueMap) {
        return;
      }

      Object.entries(values).forEach(([suffix, value]) => {
        valueMap[`${keyPath}${suffix}`] = value;
      });

      // Disable validation
      delete valueMap[keyPath];

      // The object had no values, with every subfield left unset
      keepEmptyObject(valueMap, keyPath);
    });
  });
};
