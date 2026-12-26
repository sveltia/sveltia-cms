import { getVisibleFieldValue } from '$lib/services/contents/draft/conditions';
import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import {
  getDraftFieldArgs,
  getTypedKeyPath,
  isFieldRequired,
} from '$lib/services/contents/entry/fields';
import { getStringInputValue } from '$lib/services/contents/fields/string/helpers';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { isInIndependentItem } from '$lib/services/contents/i18n/shared-values';
import { isValueEmpty } from '$lib/services/utils/object';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * TypedFieldKeyPath,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, StringField } from '$lib/types/public';
 */

/**
 * Field types whose editor shows the default locale’s value as the placeholder of its input. See
 * {@link getFallbackPlaceholder}.
 */
export const FALLBACK_PLACEHOLDER_FIELD_TYPES = ['number', 'string', 'text'];

/**
 * Get the default locale’s value to be shown as the placeholder of a translatable field left empty
 * in another locale, which the `fallback_placeholders` i18n option turns on. Many frameworks fall
 * back to the default locale’s value when a translation is empty, so the placeholder tells editors
 * what the site will show there, without copying the value into the entry as the
 * `duplicate_if_empty` i18n strategy does. The placeholder is only shown for an optional field,
 * which can be saved empty, and if the key path means the same field in both locales. That rules
 * out an item of a List field whose items are independent in each locale, and a subfield of a value
 * with another variable type in the default locale. The default locale’s value is only read for a
 * field that otherwise qualifies, so a reactive caller doesn’t depend on it needlessly.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {TypedFieldKeyPath} args.typedKeyPath Typed field key path in the locale of the pane.
 * @param {InternalLocaleCode} args.locale Locale of the pane.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale of the pane.
 * @param {boolean} [args.inEditorComponent] Whether the field is a subfield of a rich text editor
 * component, whose values live in each locale’s text.
 * @param {boolean} [args.readonly] Whether the field can’t be edited. A placeholder in its greyed
 * input would read like a saved value, so none is shown.
 * @returns {string | undefined} Placeholder, or `undefined` if there’s none to show.
 * @see https://github.com/sveltia/sveltia-cms/issues/1231
 */
export const getFallbackPlaceholder = ({
  draft,
  fieldConfig,
  keyPath,
  typedKeyPath,
  locale,
  valueMap,
  inEditorComponent = false,
  readonly = false,
}) => {
  const { widget: fieldType = 'string', i18n } = fieldConfig;
  const { defaultLocale, fallbackPlaceholders } = getDraftI18nConfig(draft);

  if (
    !draft ||
    !fallbackPlaceholders ||
    inEditorComponent ||
    readonly ||
    locale === defaultLocale ||
    (i18n !== true && i18n !== 'translate') ||
    !FALLBACK_PLACEHOLDER_FIELD_TYPES.includes(fieldType) ||
    isFieldRequired({ fieldConfig, locale }) ||
    !isValueEmpty(valueMap[keyPath]) ||
    isInIndependentItem({
      getFieldArgs: getDraftFieldArgs(draft, { valueMap }),
      locale,
      defaultLocale,
      keyPath,
    })
  ) {
    return undefined;
  }

  const defaultValueMap = getFieldValueMapSnapshot(draft, defaultLocale, keyPath);
  // The value of a field hidden by its `condition` option isn’t saved, so the site can’t show it
  const value = getVisibleFieldValue(draft, defaultLocale, keyPath);

  if (
    isValueEmpty(value) ||
    getTypedKeyPath(getDraftFieldArgs(draft, { keyPath, valueMap: defaultValueMap })) !==
      typedKeyPath
  ) {
    return undefined;
  }

  // A String field’s input doesn’t include the prefix and suffix, which are shown around it
  const placeholder =
    fieldType === 'string'
      ? getStringInputValue({
          currentValue: value,
          fieldConfig: /** @type {StringField} */ (fieldConfig),
        })
      : String(value);

  return placeholder || undefined;
};
