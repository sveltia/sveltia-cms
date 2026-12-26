import { isDraftFieldShown } from '$lib/services/contents/draft/conditions';
import { isAutoNowField } from '$lib/services/contents/fields/date-time/auto-now';
import { isPropertyWithoutImage } from '$lib/services/contents/fields/image/properties';
import { isAutoIncrementField } from '$lib/services/contents/fields/number/auto-increment';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { isFieldI18nDisabled } from '$lib/services/contents/i18n/fields';
import { isSyncedField } from '$lib/services/contents/i18n/shared-values';

/**
 * @import { EntryDraft, FlattenedEntryContent, GetFieldArgs } from '$lib/types/private';
 * @import { Field, FieldKeyPath, LocaleCode } from '$lib/types/public';
 */

/**
 * Check whether a field is validated in the given locale. One that can’t be edited there, or whose
 * value is set on save, isn’t, and neither is one that isn’t shown.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {LocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {FlattenedEntryContent} args.valueMap Entry values.
 * @param {string} [args.componentName] Rich text editor component name.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {GetFieldArgs} args.getFieldArgs Arguments for the `getField()` function.
 * @returns {boolean} Result.
 */
export const isFieldValidated = ({
  draft,
  locale,
  keyPath,
  valueMap,
  componentName,
  fieldConfig,
  getFieldArgs,
}) => {
  const { collection, isIndexFile } = draft;
  // @ts-ignore Some field types don’t have `i18n` property
  const { i18n = false } = fieldConfig;
  const { i18nEnabled, defaultLocale } = getDraftI18nConfig(draft);

  // A field in a hidden field group can’t be changed, and the value of one hidden by its
  // `condition` option, or by that of a field holding it, isn’t saved, so there’s no point in
  // validating them
  if (
    !isDraftFieldShown({
      draft,
      locale,
      keyPath,
      // An editor component’s values don’t include those of the entry
      ...(componentName ? {} : { valueMap }),
    })
  ) {
    return false;
  }

  // Skip validation on non-editable fields. A field without an `i18n` option of its own can still
  // be edited in another locale along with an ancestor using the `sync` strategy
  if (
    !componentName && // Don’t skip validation if the field is within a rich text editor component
    locale !== defaultLocale &&
    (!i18nEnabled || isFieldI18nDisabled(i18n) || i18n === 'duplicate') &&
    !isSyncedField({ fieldConfig, getFieldArgs })
  ) {
    return false;
  }

  // A DateTime field set automatically on save can’t be edited, and may be empty until then. The
  // option is ignored in a rich text editor component, whose values aren’t set on save
  if (!componentName && isAutoNowField(fieldConfig)) {
    return false;
  }

  // The same goes for a Number field numbered automatically on save
  if (
    isAutoIncrementField({
      fieldConfig,
      collection,
      isIndexFile,
      keyPath,
      inEditorComponent: !!componentName,
    })
  ) {
    return false;
  }

  // The properties of an image that hasn’t been selected aren’t shown. If the image itself is
  // required, that’s reported on its own
  return !isPropertyWithoutImage(fieldConfig, keyPath, valueMap);
};
