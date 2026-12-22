import { getIdentifierFieldName } from '$lib/services/contents/collection/identifier';
import { getVisibleFieldValue } from '$lib/services/contents/draft/conditions';
import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { getDraftFieldArgs, getField, isFieldRequired } from '$lib/services/contents/entry/fields';
import { getSeoProperty } from '$lib/services/contents/fields/seo/properties';
import { isUnsetOptionEnabled } from '$lib/services/contents/fields/unset';
import { isFieldTranslatable } from '$lib/services/contents/i18n/fields';
import { isValueEmpty } from '$lib/services/utils/object';
import { getPlainText } from '$lib/services/utils/string';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * SeoPropertyFieldProps,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Get the key paths of the entry’s own fields a site falls back to when a property is empty.
 * @param {SeoPropertyFieldProps} fieldConfig Subfield holding the property.
 * @param {EntryDraft} draft Entry draft.
 * @returns {FieldKeyPath[]} Key paths in the order of precedence.
 */
export const getFallbackKeyPaths = ({ _seoProperty: property, fallback }, { collection }) => {
  if (fallback === false) {
    return [];
  }

  if (fallback !== undefined) {
    return [fallback].flat();
  }

  if (property === 'title') {
    return [getIdentifierFieldName(/** @type {InternalEntryCollection} */ (collection))];
  }

  return property === 'description' ? ['description'] : [];
};

/**
 * Get the value of a field in a locale. A field that isn’t translated only has a value in the
 * default locale, so it’s taken from there. One hidden by its `condition` option has no value, as
 * it isn’t saved.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @returns {any} Value.
 */
export const getValueWithLocaleFallback = (draft, locale, keyPath) => {
  // Only the field itself is depended on, not the whole entry
  const valueMap = getFieldValueMapSnapshot(draft, locale, keyPath);

  if (keyPath in valueMap) {
    return getVisibleFieldValue(draft, locale, keyPath);
  }

  // With the `unset_optional_fields` output option, a translated field can be left unset, which
  // leaves it without a value of its own
  if (
    isUnsetOptionEnabled() &&
    locale !== draft.defaultLocale &&
    isFieldTranslatable(getField(getDraftFieldArgs(draft, { keyPath, valueMap }))?.i18n)
  ) {
    return undefined;
  }

  return getVisibleFieldValue(draft, draft.defaultLocale, keyPath);
};

/**
 * Get the text a site falls back to when a property is empty: the first of the entry’s own fields
 * that isn’t empty. A field that isn’t translated only has a value in the default locale, so it’s
 * taken from there.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {SeoPropertyFieldProps} args.fieldConfig Subfield holding the property.
 * @param {InternalLocaleCode} args.locale Locale.
 * @returns {string | undefined} Text in a single line, or `undefined` if there’s none.
 */
export const getSeoFallback = ({ draft, fieldConfig, locale }) => {
  if (!draft) {
    return undefined;
  }

  return getFallbackKeyPaths(fieldConfig, draft)
    .map((keyPath) => getPlainText(getValueWithLocaleFallback(draft, locale, keyPath)))
    .find((text) => !!text);
};

/**
 * Get the text to be shown as the placeholder of an empty property, to tell what the site falls
 * back to. Like `getFallbackPlaceholder()`, there’s none for a property that can’t be left empty or
 * can’t be edited.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {Field} args.fieldConfig Field configuration. Any field but an SEO property gets nothing.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {InternalLocaleCode} args.locale Locale of the pane.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale of the pane.
 * @param {boolean} [args.inEditorComponent] Whether the field is a subfield of a rich text editor
 * component, which doesn’t describe the page.
 * @param {boolean} [args.readonly] Whether the field can’t be edited.
 * @returns {string | undefined} Placeholder, or `undefined` if there’s none to show.
 */
export const getSeoPlaceholder = ({
  draft,
  fieldConfig,
  keyPath,
  locale,
  valueMap,
  inEditorComponent = false,
  readonly = false,
}) => {
  if (
    !getSeoProperty(fieldConfig) ||
    inEditorComponent ||
    readonly ||
    isFieldRequired({ fieldConfig, locale }) ||
    !isValueEmpty(valueMap[keyPath])
  ) {
    return undefined;
  }

  return getSeoFallback({
    draft,
    fieldConfig: /** @type {Field & SeoPropertyFieldProps} */ (fieldConfig),
    locale,
  });
};
