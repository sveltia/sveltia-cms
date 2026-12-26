import { getAllSubFields, someSubField } from '$lib/services/contents/fields/list/subfields';
import { isDuplicateIfEmptyField } from '$lib/services/contents/i18n/duplicate-if-empty';
import { isFieldMirrored, isFieldTranslatable } from '$lib/services/contents/i18n/fields';

/**
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Check whether any subfield of the given List or Object field, at any depth, has the `duplicate`,
 * `sync` or `duplicate_if_empty` i18n strategy. The items of a translatable List field with such a
 * subfield are paired across the locales by their position, as the subfield value is copied to the
 * item at the same position in every other locale.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const hasDuplicatedSubField = (fieldConfig) =>
  getAllSubFields(fieldConfig).some((subField) =>
    someSubField(
      subField,
      (field) => isFieldMirrored(field.i18n) || isDuplicateIfEmptyField(field),
    ),
  );

/**
 * Check whether any subfield of the given List or Object field, at any depth, holds a value of its
 * own in each locale, including a KeyValue field that only shares its keys.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const hasLocalizedSubField = (fieldConfig) =>
  getAllSubFields(fieldConfig).some((subField) =>
    someSubField(subField, ({ i18n }) => isFieldTranslatable(i18n) || i18n === 'duplicate_keys'),
  );

/**
 * Check whether the given field is a translatable List field whose items are paired across the
 * locales by their position, because it has a subfield with the `duplicate`, `sync` or
 * `duplicate_if_empty` i18n strategy. Such items are added, removed and moved in every locale at
 * once.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/1065
 */
export const isPairedList = (fieldConfig) =>
  fieldConfig.widget === 'list' &&
  isFieldTranslatable(fieldConfig.i18n) &&
  hasDuplicatedSubField(fieldConfig);

/**
 * Get the key paths of the paired List fields among the given fields, including those nested in an
 * Object field, but not those in a List field’s items, which are numbered. See
 * {@link isPairedList}.
 * @param {Field[]} fields Fields.
 * @param {FieldKeyPath} [prefix] Key path of the parent field, if any.
 * @returns {FieldKeyPath[]} Key paths.
 */
export const getPairedListKeyPaths = (fields, prefix = '') =>
  fields.flatMap((fieldConfig) => {
    const keyPath = prefix ? `${prefix}.${fieldConfig.name}` : fieldConfig.name;

    if (isPairedList(fieldConfig)) {
      return [keyPath];
    }

    const { fields: subFields } = /** @type {{ fields?: Field[] }} */ (fieldConfig);

    return fieldConfig.widget === 'object' && subFields
      ? getPairedListKeyPaths(subFields, keyPath)
      : [];
  });
