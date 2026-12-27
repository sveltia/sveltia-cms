import { isObject, toRaw } from '@sveltia/utils/object';

import { hasTemplateTags } from '$lib/services/common/template/tags';
import { suspendAutoDuplication } from '$lib/services/contents/draft';
import {
  applyDefaultValues,
  isSameVariableType,
} from '$lib/services/contents/draft/create/default-values';
import { createProxy, getListItemMatcher } from '$lib/services/contents/draft/create/proxy.svelte';
import { getRenewedUniqueValue } from '$lib/services/contents/draft/create/unique-values';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { getAliasesKey, removeAliases } from '$lib/services/contents/entry/aliases';
import {
  getDraftFieldArgs,
  getField,
  getFieldKind,
  isFieldMultiple,
} from '$lib/services/contents/entry/fields';
import {
  getAncestorKeyPaths,
  getTopLevelKey,
  hasKeyPath,
  isArrayItemKeyPath,
} from '$lib/services/contents/entry/key-paths';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import { deleteSubtree, pickSubtree } from '$lib/services/contents/entry/subtree';
import { TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { getDateTimeProperty } from '$lib/services/contents/fields/date-time/properties';
import { findHiddenField } from '$lib/services/contents/fields/hidden/helpers';
import { getDuplicateKeysFieldKeyPaths } from '$lib/services/contents/fields/key-value/duplicate-keys';
import { getPairsFromContent, setPairs } from '$lib/services/contents/fields/key-value/pairs';
import { getLocalizedFieldValue } from '$lib/services/contents/fields/locale';
import {
  isFieldLeftUnset,
  isInUnsetObject,
  isUnsetOptionEnabled,
} from '$lib/services/contents/fields/unset';
import { getInitialValue as getInitialUuidValue } from '$lib/services/contents/fields/uuid/helpers';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import {
  isFieldLocalized,
  isFieldMirrored,
  isFieldTranslatable,
} from '$lib/services/contents/i18n/fields';
import { isDuplicatedField, isFieldInLocale } from '$lib/services/contents/i18n/shared-values';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * HiddenField,
 * ObjectFieldWithTypes,
 * UuidField,
 * } from '$lib/types/public';
 */

/**
 * Run the given callback for every locale a field update has to be written to.
 *
 * A field with the `duplicate` or `sync` i18n strategy holds the same value in every locale, so an
 * update has to reach all of them, whichever locale it’s made in; any other field is written to the
 * given locale only.
 *
 * The draft proxy duplicates a `duplicate` field on its own whenever a value is assigned, which
 * would write every value twice here, so the callback runs with that suspended. Suspensions nest,
 * so a caller whose operation is wider than this loop can still suspend around the whole thing.
 *
 * A field nested in a List or Object field with the `duplicate` strategy is duplicated along with
 * it, even without the strategy of its own. Pass the draft and the key path to have that taken into
 * account, so that a list item or object added to such a field reaches every locale. The default
 * locale then comes first, so the callback can use its updated values for the other locales.
 * @param {object} args Arguments.
 * @param {Record<InternalLocaleCode, FlattenedEntryContent> | undefined} args.valueStore Value
 * store to update, e.g. `draft.currentValues`, keyed by locale.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {Field['i18n']} args.i18n Field i18n configuration.
 * @param {EntryDraft} [args.draft] Entry draft the value store belongs to.
 * @param {FieldKeyPath} [args.keyPath] Key path of the field being updated.
 * @param {(valueMap: FlattenedEntryContent, locale: InternalLocaleCode) => void} callback Function
 * to run for each target locale, taking that locale’s content and the locale code.
 */
export const forEachTargetLocale = ({ valueStore, locale, i18n, draft, keyPath }, callback) => {
  // The field configuration can only be looked up for the entry’s own values, not for those of a
  // rich text editor component, which live in another value store
  const getFieldArgs =
    draft && keyPath && valueStore === draft.currentValues
      ? getDraftFieldArgs(draft, { keyPath, valueMap: valueStore[locale] })
      : undefined;

  // Resolve the field before any callback changes the values it’s resolved from. Look up the
  // configuration rather than relying on the given `i18n`, which the caller may have defaulted to
  // `false` for a field without the option, which would hide the ancestor’s strategy
  const fieldConfig = getFieldArgs ? getField(getFieldArgs) : undefined;

  const duplicated =
    isFieldMirrored(i18n) ||
    (!!getFieldArgs &&
      isDuplicatedField({
        fieldConfig: fieldConfig ?? /** @type {Field} */ ({ i18n }),
        getFieldArgs,
      }));

  // A field in an item of a translatable List field is only written to the locales that have the
  // same item
  const matchesListItems =
    duplicated && getFieldArgs ? getListItemMatcher({ fieldConfig, getFieldArgs }) : () => true;

  const entries = Object.entries(valueStore ?? {}).sort(
    ([a], [b]) => Number(b === draft?.defaultLocale) - Number(a === draft?.defaultLocale),
  );

  suspendAutoDuplication(() => {
    entries.forEach(([_locale, valueMap]) => {
      if (
        _locale === locale ||
        (duplicated &&
          matchesListItems(valueMap) &&
          !(
            getFieldArgs &&
            isInUnsetObject({ getFieldArgs, valueMap, locale: _locale, exceptMirrored: true })
          ))
      ) {
        callback(valueMap, _locale);
      }
    });
  });
};

/**
 * Check whether the given field is a Hidden field whose default value is a template, e.g.
 * `{{uuid}}`, which is filled in for each entry rather than shared by all of them.
 * @param {Field} field Field configuration.
 * @returns {boolean} Result.
 */
const hasTemplateDefault = (field) => {
  const { widget, default: defaultValue } = /** @type {HiddenField} */ (field);

  return widget === 'hidden' && typeof defaultValue === 'string' && hasTemplateTags(defaultValue);
};

/**
 * Check whether the source locale holds the same Object field as the target locale under the
 * given key path, so its values can be copied to the new object. The key path may resolve to
 * another field there, through a list item or a parent object of another variable type, and the
 * object itself may be of another type.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FieldKeyPath} args.keyPath Key path of the Object field.
 * @param {FlattenedEntryContent} args.sourceContent Content of the locale the values are copied
 * from, usually the default locale.
 * @param {FlattenedEntryContent} args.targetContent Content of the target locale, which already
 * holds the type of the new object, if any.
 * @returns {boolean} Result.
 */
const hasSameObject = ({ draft, keyPath, sourceContent, targetContent }) => {
  const getFieldArgs = getDraftFieldArgs(draft, { keyPath, valueMap: targetContent });
  const fieldConfig = getField(getFieldArgs);

  if (!fieldConfig || getField({ ...getFieldArgs, valueMap: sourceContent }) !== fieldConfig) {
    return false;
  }

  const { types, typeKey = 'type' } = /** @type {ObjectFieldWithTypes} */ (fieldConfig);
  const typeKeyPath = `${keyPath}.${typeKey}`;

  return !types || sourceContent[typeKeyPath] === targetContent[typeKeyPath];
};

/**
 * Get the locale whose values populate the given locale’s new content: the default locale, unless
 * it has no content, as for an entry that only exists in another locale. Then it’s the first other
 * locale holding content, an enabled one if any.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.targetLanguage Target locale.
 * @returns {InternalLocaleCode | undefined} Source locale, or `undefined` if no other locale has
 * content.
 */
const getSourceLocale = ({ draft, targetLanguage }) => {
  const { currentLocales, currentValues } = draft;
  const { defaultLocale } = getDraftI18nConfig(draft);

  if (currentValues[defaultLocale]) {
    return defaultLocale;
  }

  const locales = Object.keys(currentValues).filter(
    (locale) => locale !== targetLanguage && !!currentValues[locale],
  );

  return locales.find((locale) => currentLocales[locale]) ?? locales[0];
};

/**
 * Leave out the default values that don’t belong to the value the source locale holds for the same
 * field, so that merging the two doesn’t bring back what the user has removed there, e.g. the other
 * items of a list with three default items reduced to one, the values of an object that has been
 * removed, or those of an object or list item that is now of another type. The value of a custom or
 * KeyValue field is taken as a whole, while an item of a List or other multi-value field held by
 * the source locale can still take the default values of the subfields missing there.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Default values for the target locale.
 * @param {FlattenedEntryContent} args.sourceContent Content of the source locale.
 * @param {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} args.getFieldArgs Arguments for
 * {@link getField}, except the key path and value map.
 * @param {FieldKeyPath} [args.keyPathPrefix] Key path of the parent Object field being populated.
 * What the source locale holds at or above it doesn’t matter, as the object is being added to the
 * target locale whether or not the source locale has it.
 * @returns {FlattenedEntryContent} Remaining default values.
 */
const omitReplacedDefaults = ({ content, sourceContent, getFieldArgs, keyPathPrefix }) => {
  const mergedContent = { ...content, ...sourceContent };

  /**
   * Check whether a default value goes along with what the source locale holds.
   * @param {FieldKeyPath} keyPath Key path of the default value.
   * @returns {boolean} Result.
   */
  const isApplicable = (keyPath) => {
    const keyPaths = [...getAncestorKeyPaths(keyPath), keyPath].filter(
      (path) => keyPathPrefix === undefined || path.startsWith(`${keyPathPrefix}.`),
    );

    /** @type {Field | undefined} */
    let parentField;

    return keyPaths.every((path, index) => {
      const field = getField({ ...getFieldArgs, keyPath: path, valueMap: mergedContent });
      // The key path of an item can lead to the field the item belongs to
      const isSameField = field === parentField;

      parentField = field;

      if (!field) {
        // The field only exists with the default type of the object or list item
        return !getField({ ...getFieldArgs, keyPath: path, valueMap: content });
      }

      if (field.widget === 'keyvalue' || getFieldKind(field) === 'custom') {
        return !hasKeyPath(sourceContent, path);
      }

      if (index === keyPaths.length - 1) {
        return true;
      }

      // A `null` value means the optional object is collapsed
      if (sourceContent[path] === null) {
        return false;
      }

      return (
        isSameField ||
        !(field.widget === 'list' || isFieldMultiple(field)) ||
        !hasKeyPath(sourceContent, path) ||
        hasKeyPath(sourceContent, keyPaths[index + 1])
      );
    });
  };

  return Object.fromEntries(
    Object.entries(content).filter(
      ([keyPath]) => keyPath in sourceContent || isApplicable(keyPath),
    ),
  );
};

/**
 * Populate the given localized content with values from the default locale, or from another locale
 * if the default locale has no content (see `getSourceLocale()`).
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FlattenedEntryContent} args.content Original content for the current locale.
 * @param {InternalLocaleCode} args.targetLanguage Target locale.
 * @param {FieldKeyPath} [args.keyPathPrefix] Key path of the parent Object field being populated,
 * e.g. `blocks.0.image`. When specified, only the keys under that key path are returned, so
 * unrelated source locale fields — including list items that don’t exist in the target locale —
 * are not copied over. The whole source locale content is still used to look up field
 * configurations, which requires sibling keys such as a variable type key. Nothing is copied if the
 * source locale holds another object under the key path, e.g. one of another type.
 * @returns {FlattenedEntryContent} Updated content.
 */
export const copyDefaultLocaleValues = ({ draft, content, targetLanguage, keyPathPrefix }) => {
  const { collection, fields, currentValues } = draft;
  const { defaultLocale } = getDraftI18nConfig(draft);
  const sourceLocale = getSourceLocale({ draft, targetLanguage });
  /** @type {FlattenedEntryContent} */
  const sourceContent = sourceLocale ? toRaw(currentValues[sourceLocale]) : {};

  /**
   * Pick the values under the key path of the Object field being populated.
   * @param {FlattenedEntryContent} values Values.
   * @returns {FlattenedEntryContent} Picked values.
   */
  const pickObjectValues = (values) =>
    Object.fromEntries(
      Object.entries(values).filter(([keyPath]) => keyPath.startsWith(`${keyPathPrefix}.`)),
    );

  // The source locale’s values under the key path may belong to another object, in which case the
  // new one only gets its default values, just like in the default locale
  if (
    keyPathPrefix !== undefined &&
    !hasSameObject({
      draft,
      keyPath: keyPathPrefix,
      sourceContent,
      targetContent: currentValues[targetLanguage] ?? {},
    })
  ) {
    return pickObjectValues(content);
  }

  // URL aliases are redirects from the previous paths of each locale, added on save, so the source
  // locale’s don’t apply to another locale
  removeAliases(sourceContent, getAliasesKey({ collection, fields }));

  // Each locale has a slug of its own, so the source locale’s doesn’t apply either
  const slugKey = getSlugKey({ collection, isIndexFile: draft.isIndexFile });

  if (slugKey) {
    delete sourceContent[slugKey];
  }

  const newContent = {
    ...omitReplacedDefaults({
      content: toRaw(content),
      sourceContent,
      getFieldArgs: getDraftFieldArgs(draft),
      keyPathPrefix,
    }),
    ...sourceContent,
  };

  const getFieldArgs = getDraftFieldArgs(draft, { valueMap: newContent });

  /**
   * Check whether a value belongs to a duplicated field that the source locale leaves unset, with
   * the `unset_optional_fields` output option, so the target locale’s default value doesn’t apply.
   * @param {FieldKeyPath} keyPath Key path of the value.
   * @returns {boolean} Result.
   */
  const followsUnsetField = (keyPath) =>
    !!sourceLocale &&
    keyPath.split('.').some((_part, index, parts) => {
      const fieldKeyPath = parts.slice(0, index + 1).join('.');
      const args = { ...getFieldArgs, keyPath: fieldKeyPath };
      const fieldConfig = getField(args);

      return (
        !!fieldConfig &&
        isFieldLeftUnset({
          fieldConfig,
          keyPath: fieldKeyPath,
          locale: targetLanguage,
          valueMap: sourceContent,
        }) &&
        isDuplicatedField({ fieldConfig, getFieldArgs: args })
      );
    });

  // Process the merged content
  Object.keys(newContent).forEach((keyPath) => {
    // Remove the value of a field that isn’t localized, or belongs to a List or Object field that
    // isn’t. A property that isn’t in the configuration at all is copied as is
    if (
      getField({ ...getFieldArgs, keyPath: getTopLevelKey(keyPath) }) &&
      !isFieldInLocale({ getFieldArgs, locale: targetLanguage, defaultLocale, keyPath })
    ) {
      delete newContent[keyPath];

      return;
    }

    if (followsUnsetField(keyPath)) {
      delete newContent[keyPath];

      return;
    }

    const field = getField({ ...getFieldArgs, keyPath });

    if (!field) {
      return;
    }

    const { widget: fieldType = 'text' } = field;

    // A field without an `i18n` option of its own is duplicated along with a List or Object field
    // using the `duplicate` or `sync` strategy
    const i18n =
      field.i18n ??
      (isDuplicatedField({ fieldConfig: field, getFieldArgs: { ...getFieldArgs, keyPath } })
        ? 'duplicate'
        : false);

    // Reset the field value to the default value or an empty string if the field is a text-like
    // field type and i18n is enabled, because the content would likely be translated by the user.
    // Otherwise, the content would be copied from the source locale. A `duplicate_if_empty` field
    // keeps the default locale’s value until the user enters one of their own, but not another
    // locale’s, which is in another language
    if (
      TEXT_FIELD_TYPES.includes(fieldType) &&
      // A time zone goes with the date, which is copied
      getDateTimeProperty(field) !== 'timezone' &&
      isFieldTranslatable(i18n) &&
      (i18n !== 'duplicate_if_empty' || sourceLocale !== defaultLocale)
    ) {
      newContent[keyPath] = content[keyPath] ?? '';
    }

    // A translatable field holding a value unique to the locale gets one of its own rather than the
    // source locale’s, just like each locale of a new draft does. A UUID field keeps a UUID the
    // locale already has (see `fillUuidValues()`); a Compute field generating UUIDs is cleared,
    // and a Hidden field whose default is a template, like `{{locale}}` or `{{uuid}}`, gets it
    // filled in again (see `getRenewedUniqueValue()`). A Hidden field with a static default is
    // copied like any other value, so an entry keeps a value saved with an older configuration
    if (isFieldTranslatable(i18n)) {
      if (fieldType === 'uuid') {
        newContent[keyPath] =
          content[keyPath] || getInitialUuidValue(/** @type {UuidField} */ (field));
      } else if (fieldType === 'compute' || hasTemplateDefault(field)) {
        newContent[keyPath] = getRenewedUniqueValue({
          fieldConfig: field,
          keyPath,
          value: newContent[keyPath],
          locale: targetLanguage,
          defaultLocale,
        });
      }
    }

    // A value copied from the source locale may be a Relation field value holding that locale as a
    // prefix, or a DateTime field value written in its language with the `localize_format` option,
    // so localize it for the target locale
    if (keyPath in sourceContent) {
      newContent[keyPath] = getLocalizedFieldValue({
        fieldConfig: field,
        value: newContent[keyPath],
        // The value was copied, so there is a source locale
        sourceLocale: /** @type {InternalLocaleCode} */ (sourceLocale),
        targetLocale: targetLanguage,
      });
    }

    // Remove `null` values for object fields if i18n is enabled and the field is enabled in the
    // source locale, otherwise the subfields will not be saved in the current locale
    // With the `unset_optional_fields` output option, `{}` is all an object with nothing set has
    if (
      fieldType === 'object' &&
      isFieldLocalized(i18n) &&
      sourceContent[keyPath] !== null &&
      !(isUnsetOptionEnabled() && isObject(newContent[keyPath]))
    ) {
      delete newContent[keyPath];
    }
  });

  // A KeyValue field with the `duplicate_keys` strategy takes its keys from the source locale but
  // not its values, which are left for the user to fill in like a translatable text field. The
  // merged content holds the pairs of every such field that is still enabled in this locale
  getDuplicateKeysFieldKeyPaths({
    valueStore: { [targetLanguage]: newContent },
    getFieldArgs,
  }).forEach((keyPath) => {
    setPairs(
      newContent,
      keyPath,
      getPairsFromContent(sourceContent, keyPath).map(([key]) => [
        key,
        content[`${keyPath}.${key}`] ?? '',
      ]),
    );
  });

  return keyPathPrefix !== undefined ? pickObjectValues(newContent) : newContent;
};

/**
 * Give the translatable Hidden fields of a locale being enabled the values the default value
 * providers gave for it, in place of the ones copied from the default locale. The user can’t see
 * or change them, just like a Hidden field whose default value is a template.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FlattenedEntryContent} args.content Content of the locale, modified in place.
 * @returns {FlattenedEntryContent} The same content.
 */
const applyProvidedHiddenValues = ({ draft, locale, content }) => {
  const provided = draft.defaultValues?.[locale] ?? {};
  const getFieldArgs = getDraftFieldArgs(draft, { valueMap: content });
  /** @type {Set<FieldKeyPath>} */
  const hiddenKeyPaths = new Set();

  Object.keys(provided).forEach((keyPath) => {
    const hidden = findHiddenField({ ...getFieldArgs, keyPath });

    // The items of a list are the default locale’s, which the user can have changed
    if (
      hidden &&
      isFieldTranslatable(hidden.fieldConfig.i18n) &&
      !isArrayItemKeyPath(hidden.keyPath) &&
      // The user can have removed the object the field is in
      getAncestorKeyPaths(hidden.keyPath).every(
        (ancestor) => content[ancestor] !== null && hasKeyPath(content, ancestor),
      ) &&
      isSameVariableType({
        getFieldArgs: { ...getFieldArgs, keyPath: hidden.keyPath },
        defaultValues: provided,
      })
    ) {
      hiddenKeyPaths.add(hidden.keyPath);
    }
  });

  hiddenKeyPaths.forEach((hiddenKeyPath) => {
    deleteSubtree(content, hiddenKeyPath);
    Object.assign(content, pickSubtree(provided, hiddenKeyPath));
  });

  return content;
};

/**
 * Enable or disable the given locale’s content output for the entry draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 */
export const toggleLocale = ({ draft, locale }) => {
  const { fields, defaultLocale, currentLocales, currentValues, validities, validationMessages } =
    draft;

  const enabled = !currentLocales[locale];

  currentLocales[locale] = enabled;

  // Initialize the content for the locale
  if (enabled && !currentValues[locale]) {
    const newContent = getDefaultValues({ fields, locale, defaultLocale });

    if (draft.defaultValues?.[locale]) {
      applyDefaultValues({
        content: newContent,
        defaultValues: draft.defaultValues[locale],
        fields,
        locale,
        defaultLocale,
        getFieldArgs: getDraftFieldArgs(draft),
      });
    }

    draft.originalValues[locale] = newContent;

    currentValues[locale] = createProxy({
      draft,
      locale,
      target: applyProvidedHiddenValues({
        draft,
        locale,
        content: copyDefaultLocaleValues({ draft, content: newContent, targetLanguage: locale }),
      }),
    });

    return;
  }

  validities[locale] = {};
  validationMessages[locale] = {};
};
