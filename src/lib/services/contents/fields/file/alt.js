import { getAssetMetadataDefaultLocale } from '$lib/services/assets/data/metadata';
import {
  findComponentTextField,
  findNestedTextField,
  setTextFieldValue,
} from '$lib/services/contents/fields/file/adjacent';
import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';

/**
 * @import { DraftValueStoreKey, EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import { FieldKeyPath, StringField, TextField } from '$lib/types/public';
 */

/**
 * @typedef {object} AltTextField
 * @property {DraftValueStoreKey} valueStoreKey Value store key of the field.
 * @property {FieldKeyPath} keyPath Key path of the field.
 * @property {StringField | TextField} [fieldConfig] Field configuration, for a field outside a
 * rich text editor component.
 */

/**
 * Name of the field next to a File or Image field that takes the alternative text of the image.
 */
const ALT_FIELD_NAME = 'alt';

/**
 * Find the field next to a File or Image field that takes the alternative text of the image: the
 * `alt` field of the rich text editor component the file field belongs to, like that of the
 * built-in image components, or a String or Text field named `alt` in the same Object field or
 * List item, which can be edited in the given locale.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {DraftValueStoreKey} args.valueStoreKey Value store key of the file field.
 * @param {string} [args.componentName] Name of the component the field belongs to, if any.
 * @param {FieldKeyPath} args.keyPath Key path of the file field.
 * @returns {AltTextField | undefined} Field, if any.
 */
export const getAltTextField = ({ draft, locale, valueStoreKey, componentName, keyPath }) => {
  if (!draft) {
    return undefined;
  }

  const componentField = findComponentTextField({
    valueStoreKey,
    componentName,
    keyPath,
    name: ALT_FIELD_NAME,
  });

  if (componentField) {
    return { valueStoreKey, keyPath: componentField.keyPath };
  }

  const nestedField = findNestedTextField({
    draft,
    locale,
    valueStoreKey,
    keyPath,
    names: [ALT_FIELD_NAME],
  });

  return nestedField
    ? { valueStoreKey, keyPath: nestedField.keyPath, fieldConfig: nestedField.fieldConfig }
    : undefined;
};

/**
 * Get the alternative text an existing asset has in its metadata for the given locale.
 * @param {Record<string, string> | undefined} alt Alternative text, keyed by locale. That of a
 * monolingual site is keyed by {@link DEFAULT_LOCALE_KEY}, which a multilingual site falls back to.
 * An entry without i18n on a multilingual site falls back to the site’s default locale.
 * @param {InternalLocaleCode} locale Locale being edited.
 * @returns {string | undefined} Alternative text, if any.
 */
export const getAltTextForLocale = (alt, locale) =>
  alt?.[locale] ??
  alt?.[DEFAULT_LOCALE_KEY] ??
  (locale === DEFAULT_LOCALE_KEY ? alt?.[getAssetMetadataDefaultLocale()] : undefined);

/**
 * Fill the given alternative text field with the alternative text an existing asset has in its
 * metadata, unless the field already has a value, which the user may have written for this image.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {AltTextField} args.target Field found with {@link getAltTextField}.
 * @param {Record<string, string>} args.alt Alternative text, keyed by locale. That of a monolingual
 * site is keyed by {@link DEFAULT_LOCALE_KEY}, which a multilingual site falls back to. An entry
 * without i18n on a multilingual site falls back to the site’s default locale.
 * @returns {boolean} Whether the field has been filled.
 */
export const fillAltText = ({ draft, locale, target, alt }) => {
  const { valueStoreKey, keyPath, fieldConfig } = target;
  const text = getAltTextForLocale(alt, locale);
  const currentValue = draft[valueStoreKey][locale]?.[keyPath];

  if (!text || (typeof currentValue === 'string' && currentValue.trim())) {
    return false;
  }

  setTextFieldValue({ draft, locale, valueStoreKey, keyPath, fieldConfig, value: text });

  return true;
};
