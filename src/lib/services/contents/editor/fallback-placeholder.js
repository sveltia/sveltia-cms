import { isFieldRequired } from '$lib/services/contents/entry/fields';
import { getStringInputValue } from '$lib/services/contents/fields/string/helpers';
import { isValueEmpty } from '$lib/services/utils/object';

/**
 * @import {
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * TypedFieldKeyPath,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, StringField } from '$lib/types/public';
 */

/**
 * Field types whose editor shows the default locale’s value as the placeholder of its input. See
 * {@link canShowFallbackPlaceholder}.
 */
export const FALLBACK_PLACEHOLDER_FIELD_TYPES = ['number', 'string', 'text'];

/**
 * Check if a translatable field left empty in another locale shows the default locale’s value as
 * its placeholder, which the `fallback_placeholders` i18n option turns on. Many frameworks fall
 * back to the default locale’s value when a translation is empty, so the placeholder tells editors
 * what the site will show there, without copying the value into the entry as the
 * `duplicate_if_empty` i18n strategy does. The placeholder is only shown for an optional field,
 * which can be saved empty, at a key path that means the same in every locale. That rules out a
 * field in a List item, whose position may differ between locales, and a subfield of a
 * variable-type Object field, whose type may differ: either one makes the typed key path differ
 * from the key path. The default locale’s value isn’t looked at here, so a reactive caller only
 * depends on it for a field that qualifies.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {TypedFieldKeyPath} args.typedKeyPath Typed field key path.
 * @param {InternalLocaleCode} args.locale Locale of the pane.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {boolean} args.fallbackPlaceholders Whether the `fallback_placeholders` i18n option is
 * enabled for the entry, which implies that i18n is enabled.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale of the pane.
 * @param {boolean} [args.inEditorComponent] Whether the field is a subfield of a rich text editor
 * component, whose values live in each locale’s text.
 * @param {boolean} [args.readonly] Whether the field can’t be edited. A placeholder in its greyed
 * input would read like a saved value, so none is shown.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/1231
 */
export const canShowFallbackPlaceholder = ({
  fieldConfig,
  keyPath,
  typedKeyPath,
  locale,
  defaultLocale,
  fallbackPlaceholders,
  valueMap,
  inEditorComponent = false,
  readonly = false,
}) => {
  const { widget: fieldType = 'string', i18n } = fieldConfig;

  return (
    fallbackPlaceholders &&
    !inEditorComponent &&
    !readonly &&
    locale !== defaultLocale &&
    (i18n === true || i18n === 'translate') &&
    FALLBACK_PLACEHOLDER_FIELD_TYPES.includes(fieldType) &&
    !isFieldRequired({ fieldConfig, locale }) &&
    typedKeyPath === keyPath &&
    isValueEmpty(valueMap[keyPath])
  );
};

/**
 * Get the placeholder to be shown for the given default locale’s value of a field that qualifies
 * for it. See {@link canShowFallbackPlaceholder}.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {any} args.value Default locale’s value of the field.
 * @returns {string | undefined} Placeholder, or `undefined` if there’s none to show.
 */
export const getFallbackPlaceholder = ({ fieldConfig, value }) => {
  if (isValueEmpty(value)) {
    return undefined;
  }

  // A String field’s input doesn’t include the prefix and suffix, which are shown around it
  const placeholder =
    (fieldConfig.widget ?? 'string') === 'string'
      ? getStringInputValue({
          currentValue: value,
          fieldConfig: /** @type {StringField} */ (fieldConfig),
        })
      : String(value);

  return placeholder || undefined;
};
