import { isObject } from '@sveltia/utils/object';
import equal from 'fast-deep-equal';

import {
  collectFieldValues,
  filterRealValues,
  suspendAutoDuplication,
} from '$lib/services/contents/draft';
import { isDraftFieldShown } from '$lib/services/contents/draft/conditions';
import {
  applyDefaultValues,
  isSameVariableType,
  syncMirroredValues,
} from '$lib/services/contents/draft/create/default-values';
import { populateDefaultValue } from '$lib/services/contents/draft/defaults';
import { clearHeldValues, getHeldKeyPaths } from '$lib/services/contents/draft/held-values';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import {
  getParentKeyPath,
  hasKeyPath,
  isArrayItemKeyPath,
  isInRemovedObject,
} from '$lib/services/contents/entry/key-paths';
import { deleteSubtree, pickSubtree } from '$lib/services/contents/entry/subtree';
import { hasTypeDefault } from '$lib/services/contents/fields/custom/defaults';
import { applyDefaultTimeZone } from '$lib/services/contents/fields/date-time/default-zone';
import { isInHiddenFieldGroup } from '$lib/services/contents/fields/field-groups';
import { syncAllDuplicateKeys } from '$lib/services/contents/fields/key-value/duplicate-keys';
import { getListFieldInfo } from '$lib/services/contents/fields/list/helpers';
import { isPairedList } from '$lib/services/contents/fields/list/pairing';
import { getFlatSubFields } from '$lib/services/contents/fields/list/subfields';
import { getLocalizedFieldValue } from '$lib/services/contents/fields/locale';
import {
  isFieldUnset,
  isFieldUnsettable,
  isInUnsetObject,
  keepEmptyObject,
} from '$lib/services/contents/fields/unset';
import {
  getMainValueKeyPath,
  getPairedKeyPath,
  isDuplicateIfEmptyField,
  isFieldEmpty,
} from '$lib/services/contents/i18n/duplicate-if-empty';
import { isFieldMirrored, isFieldTranslatable } from '$lib/services/contents/i18n/fields';
import { localizeDefaultValue } from '$lib/services/contents/i18n/options';
import { getInheritedI18nOption } from '$lib/services/contents/i18n/shared-values';
import { isValueEmpty } from '$lib/services/utils/object';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * GetFieldArgs,
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * LocaleContentMap,
 * } from '$lib/types/private';
 * @import {
 * ComplexListField,
 * Field,
 * FieldKeyPath,
 * ListField,
 * ObjectField,
 * } from '$lib/types/public';
 */

/**
 * Field types whose value a user doesn’t enter, so it’s kept when the field, or the Object field
 * holding it, is cleared or restored to its default value: a Hidden field holds a value set by the
 * developer, a UUID field identifies the entry or object, and a Compute field is derived from the
 * other fields anyway.
 */
const PRESERVED_FIELD_TYPES = ['compute', 'hidden', 'uuid'];

/**
 * @typedef {'clear' | 'restore' | 'unset' | 'set'} FieldResetAction
 * What to do with a field: clear its value, restore its default value, remove its property with the
 * `unset_optional_fields` output option, or give a field left unset a value, which is its default
 * value if it has one, or the value clearing would give it.
 */

/**
 * @typedef {object} DraftDefaults
 * @property {LocaleContentMap} [defaultValues] Values of the default value providers.
 * @property {Field[]} fields Fields of the entry.
 * @property {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} getFieldArgs Arguments for `getField()`.
 */

/**
 * @typedef {object} ResetContentArgs
 * @property {FlattenedEntryContent} content Flattened content for the locale, modified in place.
 * @property {Field} fieldConfig Field configuration.
 * @property {FieldKeyPath} keyPath Field key path.
 * @property {InternalLocaleCode} locale Locale of the content.
 * @property {InternalLocaleCode} defaultLocale Default locale of the entry draft.
 * @property {Field['i18n']} [inheritedI18n] `i18n` option of the nearest ancestor field that has
 * one. A field without the option of its own is duplicated along with an ancestor using the
 * `duplicate` or `sync` strategy, but it’s only translatable with an `i18n` option of its own.
 * @property {boolean} [mirror] Whether the content belongs to another locale than the one being
 * reset, which holds the same values as that locale for the fields using the `duplicate` or `sync`
 * strategy, and the same items for the paired List fields. Only those fields are reset then.
 * @property {boolean} [syncOnly] Whether only the fields using the `sync` strategy are mirrored,
 * as the locale being reset isn’t the default locale, where a `duplicate` field can’t be edited and
 * the items of a paired List field can’t be added or removed.
 * @property {FieldResetAction} [action] What to do with the field. Default: `clear`.
 * @property {DraftDefaults} [defaults] Values of the default value providers of the draft, which
 * take the place of the default values in the configuration.
 * @property {FlattenedEntryContent} [valueMap] Flattened content for the locale, where the variable
 * types of the ancestors are looked up. Given if `content` only holds the values of the field.
 */

/**
 * Add an empty object for the object or list item holding the given field, if removing the field
 * has left nothing of it, so it isn’t removed along with its last field.
 * @param {FlattenedEntryContent} content Flattened content for the locale, modified in place.
 * @param {FieldKeyPath} keyPath Key path of the removed field.
 */
const keepContainer = (content, keyPath) => {
  const parentKeyPath = getParentKeyPath(keyPath);

  if (parentKeyPath) {
    keepEmptyObject(content, parentKeyPath);
  }
};

/**
 * Check whether the field can be reset in the locale of the content.
 * @param {ResetContentArgs} args Arguments.
 * @returns {boolean} Result.
 */
const isResettable = (args) => {
  const { fieldConfig, locale, defaultLocale, inheritedI18n } = args;
  const { mirror = false, syncOnly = false } = args;
  const { i18n: ownI18n } = fieldConfig;
  const i18n = ownI18n ?? inheritedI18n;

  // Another locale follows the locale being reset where the field holds the same value in every
  // locale, and a paired List field holds the same items in every locale, although their values are
  // translatable
  if (mirror) {
    // The keys of a `duplicate_keys` field are the same in every locale, so it’s there in all of
    // them or none
    const { action } = args;

    return syncOnly
      ? i18n === 'sync'
      : isFieldMirrored(i18n) ||
          isPairedList(fieldConfig) ||
          (i18n === 'duplicate_keys' && (action === 'unset' || action === 'set'));
  }

  // A field that isn’t translatable follows the default locale, so it can’t be edited in another
  // locale, unless it’s kept in sync with the other locales
  return locale === defaultLocale || isFieldTranslatable(ownI18n) || i18n === 'sync';
};

/**
 * Remove the property of the given field, along with its subfields.
 * @param {FlattenedEntryContent} content Flattened content for the locale, modified in place.
 * @param {FieldKeyPath} keyPath Field key path.
 */
const removeValue = (content, keyPath) => {
  if (!isFieldUnset(content, keyPath)) {
    deleteSubtree(content, keyPath);
    keepContainer(content, keyPath);
  }
};

/**
 * Get the values the default value providers give the field and its subfields for a locale. A field
 * in a list item has none, as the item may not be the one the providers gave a value for: the items
 * can have been added, removed or reordered. Neither has a field in an object of another variable
 * type than the one the providers gave.
 * @param {ResetContentArgs} args Arguments. `locale` is the one the values are given for.
 * @returns {FlattenedEntryContent | undefined} Values, or `undefined` if there is none.
 */
const getLocaleProvidedValues = ({ defaults, locale, keyPath, content, valueMap = content }) => {
  const defaultValues = defaults?.defaultValues?.[locale];

  if (!defaultValues || isArrayItemKeyPath(keyPath)) {
    return undefined;
  }

  const provided = pickSubtree(defaultValues, keyPath);

  return Object.keys(provided).length &&
    isSameVariableType({
      getFieldArgs: { ...defaults.getFieldArgs, keyPath, valueMap },
      defaultValues,
    })
    ? provided
    : undefined;
};

/**
 * Get the fields whose values are provided together with the given one’s: the field itself, and the
 * other one of a date and its time zone for a `duplicate_if_empty` field, which takes the default
 * locale’s values only if it has neither.
 * @param {ResetContentArgs} args Arguments.
 * @returns {ResetContentArgs[]} Arguments for each field.
 */
const getProvidedTargets = (args) => {
  const { fieldConfig, keyPath, content, valueMap = content, defaults } = args;

  const pairedKeyPath = isDuplicateIfEmptyField(fieldConfig)
    ? getPairedKeyPath(fieldConfig, keyPath)
    : undefined;

  const pairedConfig =
    pairedKeyPath && defaults
      ? getField({ ...defaults.getFieldArgs, keyPath: pairedKeyPath, valueMap })
      : undefined;

  return pairedConfig
    ? [args, { ...args, fieldConfig: pairedConfig, keyPath: /** @type {string} */ (pairedKeyPath) }]
    : [args];
};

/**
 * Get the values the default value providers give the field and its subfields. As in a new entry, a
 * `duplicate_if_empty` field that would be empty takes the value given for the default locale.
 * @param {ResetContentArgs} args Arguments.
 * @returns {FlattenedEntryContent | undefined} Values, or `undefined` if there is none.
 */
const getProvidedValues = (args) => {
  const { fieldConfig, locale, defaultLocale } = args;
  const targets = getProvidedTargets(args);

  /**
   * Put the values provided for each field together.
   * @param {(target: ResetContentArgs) => FlattenedEntryContent | undefined} get Get the values of
   * a field.
   * @returns {FlattenedEntryContent | undefined} Values, or `undefined` if there is none.
   */
  const merge = (get) => {
    const values = targets.map(get);

    return values.some(Boolean) ? Object.assign({}, ...values) : undefined;
  };

  const provided = merge(getLocaleProvidedValues);

  if (locale === defaultLocale || !isDuplicateIfEmptyField(fieldConfig)) {
    return provided;
  }

  const isEmpty = targets.every((target) => {
    const own = getLocaleProvidedValues(target);

    if (own) {
      return isValueEmpty(own[getMainValueKeyPath(target.fieldConfig, target.keyPath)]);
    }

    return isValueEmpty(
      /** @type {{ default?: any }} */ (
        localizeDefaultValue({ fieldConfig: target.fieldConfig, locale, defaultLocale })
      ).default,
    );
  });

  if (!isEmpty) {
    return provided;
  }

  const fallback = merge((target) => {
    const values = getLocaleProvidedValues({ ...target, locale: defaultLocale });

    return (
      values &&
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
          key,
          getLocalizedFieldValue({
            fieldConfig: target.fieldConfig,
            value,
            sourceLocale: defaultLocale,
            targetLocale: locale,
          }),
        ]),
      )
    );
  });

  return fallback ?? provided;
};

/**
 * Give the empty `duplicate_if_empty` fields in an object the values the default value providers
 * give the default locale. See {@link getProvidedValues}.
 * @param {ResetContentArgs} args Arguments for the object.
 */
const fillEmptySubFields = (args) => {
  const { content, fieldConfig, keyPath } = args;

  (getFlatSubFields(fieldConfig, content, keyPath) ?? []).forEach((subField) => {
    const subFieldArgs = {
      ...args,
      fieldConfig: subField,
      keyPath: `${keyPath}.${subField.name}`,
    };

    if (subField.widget === 'object') {
      fillEmptySubFields(subFieldArgs);
    } else if (
      isDuplicateIfEmptyField(subField) &&
      isFieldEmpty({ content, fieldConfig: subField, keyPath: subFieldArgs.keyPath })
    ) {
      Object.assign(content, getProvidedValues(subFieldArgs));
    }
  });
};

/**
 * Replace the value of a field other than an Object field with its default value or an empty one.
 * @param {ResetContentArgs & { restore: boolean }} args Arguments. `restore` is whether to use the
 * default value.
 */
const replaceValue = (args) => {
  const { content, fieldConfig, keyPath, locale, defaultLocale, inheritedI18n } = args;
  const { action = 'clear', restore } = args;
  const { widget: fieldType = 'string', i18n: ownI18n } = fieldConfig;
  const i18n = ownI18n ?? inheritedI18n;
  const set = action === 'set';
  const wasSet = !isFieldUnset(content, keyPath);

  deleteSubtree(content, keyPath);

  const provided = restore ? getProvidedValues(args) : undefined;

  if (provided) {
    Object.assign(content, provided);

    // The other one of a date and its time zone may be all that is provided
    if (hasKeyPath(provided, keyPath)) {
      return;
    }
  }

  if (!restore) {
    if (fieldType === 'keyvalue') {
      // No pairs, just the placeholder the editor stores for an empty KeyValue field, so that the
      // field still gets validated
      content[keyPath] = null;

      return;
    }

    if (fieldType === 'list') {
      // An empty list, even for a required List field limited to one item, which would get an
      // item from its default value
      content[keyPath] = [];

      return;
    }
  }

  populateDefaultValue({
    content,
    keyPath,
    // With the `i18n` option that applies to the field, so a value duplicated along with an
    // ancestor is written in another locale as well. Clearing ignores the default value
    fieldConfig: /** @type {Field} */ ({
      ...fieldConfig,
      i18n,
      ...(restore ? {} : { default: undefined, default_localized: undefined }),
    }),
    locale,
    defaultLocale,
    dynamicValues: {},
    // Only restoring can leave the field unset, as a new entry would
    allowUnset: restore && !set,
  });

  if (isFieldUnset(content, keyPath)) {
    if (set) {
      // An empty default value, like `{}` for a KeyValue field, has to be stored all the same
      content[keyPath] = null;
    } else if (wasSet) {
      keepContainer(content, keyPath);
    }
  }
};

/**
 * Reset the value of the given field in the given content, recursing into the subfields of an
 * Object field, whose type is kept along with the object itself.
 *
 * Clearing leaves a List field without items and a KeyValue field without pairs, although the
 * editor of a KeyValue field or a List field without subfields still shows a blank row to type
 * into. Any other field gets the value it would have without a default, e.g. an empty string or
 * `false`. Restoring gives every field the value a new entry would have instead, taking the
 * `default` option into account.
 *
 * The subfields the user can’t edit in the locale are left alone, as are the read-only ones, those
 * listed in {@link PRESERVED_FIELD_TYPES}, those in a hidden field group, and a List field whose
 * items can’t be removed or, when restoring, added. Clearing leaves a field that is unset as it is.
 * @param {ResetContentArgs} args Arguments.
 */
const resetContent = (args) => {
  const { content, fieldConfig, keyPath, locale, defaultLocale, inheritedI18n } = args;
  const { action = 'clear' } = args;
  const { widget: fieldType = 'string', i18n: ownI18n } = fieldConfig;
  const i18n = ownI18n ?? inheritedI18n;

  if (PRESERVED_FIELD_TYPES.includes(fieldType) || /** @type {any} */ (fieldConfig).readonly) {
    return;
  }

  // The user can’t see a subfield in a hidden field group, so wouldn’t know its value is gone. A
  // field left unset is still given its default value along with the rest of its object
  if ((action === 'clear' || action === 'restore') && isInHiddenFieldGroup(fieldConfig)) {
    return;
  }

  // A List field with subfields keeps its items if the user can’t remove them: clearing removes
  // every item, and restoring the default value can remove items as well as add them. Setting a
  // value to a field left unset removes nothing
  if (
    action !== 'set' &&
    fieldType === 'list' &&
    getListFieldInfo(/** @type {ListField} */ (fieldConfig)).hasSubFields
  ) {
    const { allow_add: allowAdd = true, allow_remove: allowRemove = true } =
      /** @type {ComplexListField} */ (fieldConfig);

    if (!allowRemove || (action === 'restore' && !allowAdd)) {
      return;
    }
  }

  const unsettable = isFieldUnsettable({ fieldConfig, keyPath, locale });

  if (action === 'clear' && unsettable && isFieldUnset(content, keyPath)) {
    return;
  }

  const resettable = isResettable(args);

  if (action === 'unset') {
    if (unsettable && resettable) {
      removeValue(content, keyPath);
    }

    return;
  }

  let restore = action === 'restore';
  const provided = getProvidedValues(args);

  if (action === 'set') {
    if (!resettable || !isFieldUnset(content, keyPath)) {
      return;
    }

    const { default: defaultValue } = /** @type {{ default?: any }} */ (
      localizeDefaultValue({ fieldConfig, locale, defaultLocale })
    );

    restore = !!provided || defaultValue !== undefined || hasTypeDefault(fieldType);
  }

  // The subfields of an Object field are checked one by one, as their `i18n` options can differ
  if (fieldType === 'object') {
    // An object with nothing in it takes what the providers give as a whole
    if (
      restore &&
      provided &&
      resettable &&
      (content[keyPath] === null || isFieldUnset(content, keyPath))
    ) {
      const { fields, getFieldArgs } = /** @type {DraftDefaults} */ (args.defaults);

      // As in a new entry, the default value of the object itself comes first, if any. It can hold
      // the variable type and subfields the providers give no value for
      deleteSubtree(content, keyPath);
      populateDefaultValue({
        content,
        keyPath,
        fieldConfig: /** @type {Field} */ ({ ...fieldConfig, i18n }),
        locale,
        defaultLocale,
        dynamicValues: {},
      });

      applyDefaultValues({
        content,
        defaultValues: provided,
        fields,
        locale,
        defaultLocale,
        getFieldArgs,
      });
      fillEmptySubFields(args);

      return;
    }

    // A `null` value means the optional Object field is collapsed, so it has nothing to reset
    if (content[keyPath] === null) {
      return;
    }

    // With the `i18n` option that applies to the field, so a duplicated field takes the default
    // locale’s localized default
    const objectConfig = /** @type {ObjectField} */ ({ ...fieldConfig, i18n });

    const { default: objectDefault } = /** @type {ObjectField} */ (
      localizeDefaultValue({ fieldConfig: objectConfig, locale, defaultLocale })
    );

    // An object another locale has left unset isn’t added to it
    if (args.mirror && unsettable && !isFieldMirrored(i18n) && isFieldUnset(content, keyPath)) {
      return;
    }

    // Restoring gives what a new entry would have, which doesn’t include an optional object left
    // unset without a default value of its own
    if (restore && unsettable && objectDefault === undefined && isFieldUnset(content, keyPath)) {
      return;
    }

    (getFlatSubFields(fieldConfig, content, keyPath) ?? []).forEach((subField) => {
      // The default value of the Object field as a whole takes precedence over the subfield’s own,
      // including its localized one
      const subFieldConfig =
        restore && isObject(objectDefault) && Object.hasOwn(objectDefault, subField.name)
          ? /** @type {Field} */ ({
              ...subField,
              default: objectDefault[subField.name],
              default_localized: undefined,
            })
          : subField;

      resetContent({
        ...args,
        fieldConfig: subFieldConfig,
        keyPath: `${keyPath}.${subField.name}`,
        inheritedI18n: i18n,
      });
    });

    // A restored date gets its time zone back, as in a new entry
    if (restore) {
      applyDefaultTimeZone({
        content,
        keyPath,
        fieldConfig: objectConfig,
        locale,
        defaultLocale,
        dynamicValues: {},
        onlyIfNoZone: true,
      });
    }

    return;
  }

  if (resettable) {
    replaceValue({ ...args, restore });
  }
};

/**
 * Give the other locales the default locale’s values for the fields, or the subfields of an object,
 * that hold the same value in every locale, once the default values have been restored: the default
 * value providers can give another value for each locale, or none. Call this only after every field
 * is reset, as it goes through the whole content.
 * @param {object} args Arguments.
 * @param {LocaleContentMap} args.valueStore Value store keyed by locale, modified in place.
 * @param {FieldKeyPath[]} args.keyPaths Key paths of the fields that have been reset.
 * @param {InternalLocaleCode} args.defaultLocale Default locale of the entry draft.
 * @param {DraftDefaults} [args.defaults] Values of the default value providers.
 * @param {FieldResetAction} [args.action] What has been done with the fields.
 */
const syncRestoredValues = ({ valueStore, keyPaths, defaultLocale, defaults, action }) => {
  // The default locale can be disabled
  if (
    !defaults?.defaultValues ||
    !valueStore[defaultLocale] ||
    (action !== 'restore' && action !== 'set')
  ) {
    return;
  }

  const { getFieldArgs } = defaults;
  // The values of a draft are proxies, which can’t be cloned
  const defaultContent = getSnapshot(valueStore[defaultLocale]);

  Object.entries(valueStore).forEach(([locale, content]) => {
    if (locale === defaultLocale) {
      return;
    }

    const setKeyPaths = keyPaths.filter((keyPath) => !isFieldUnset(content, keyPath));

    syncMirroredValues({ content, defaultContent, keyPaths, locale, defaultLocale, getFieldArgs });

    // The default locale can have left every field of the object unset
    setKeyPaths.forEach((keyPath) => {
      keepEmptyObject(content, keyPath);
    });
  });
};

/**
 * Reset the given field in a locale of the given value store and in the other locales where the
 * field holds the same value: any locale where it’s duplicated if that’s the default locale, and
 * any locale where it’s synced otherwise.
 * @param {object} args Arguments.
 * @param {LocaleContentMap} args.valueStore Value store keyed by locale, modified in place.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {InternalLocaleCode} args.locale Locale to reset the field in.
 * @param {InternalLocaleCode} args.defaultLocale Default locale of the entry draft.
 * @param {Field['i18n']} [args.inheritedI18n] `i18n` option that applies to the field.
 * @param {FieldResetAction} [args.action] What to do with the field. Default: `clear`.
 * @param {GetFieldArgs} [args.getFieldArgs] Arguments for the `getField()` function, for a field
 * that can be within an Object field.
 * @param {DraftDefaults} [args.defaults] Values of the default value providers.
 */
const resetFieldInStore = ({ valueStore, locale, getFieldArgs, ...args }) => {
  const syncOnly = locale !== args.defaultLocale;

  resetContent({
    ...args,
    content: valueStore[locale],
    locale,
  });

  Object.entries(valueStore).forEach(([otherLocale, content]) => {
    if (
      otherLocale !== locale &&
      // Restoring a field mustn’t bring back the object it’s in if that’s removed there
      !isInRemovedObject(content, args.keyPath) &&
      // A field of an object the other locale has left unset would add the object to it
      !(
        getFieldArgs &&
        isInUnsetObject({
          getFieldArgs,
          valueMap: content,
          locale: otherLocale,
          exceptMirrored: true,
        })
      )
    ) {
      resetContent({
        ...args,
        content,
        locale: otherLocale,
        mirror: true,
        syncOnly,
      });
    }
  });
};

/**
 * Get what {@link resetContent} needs to apply the values of the default value providers.
 * @param {EntryDraft} draft Entry draft.
 * @returns {DraftDefaults} Defaults.
 */
const getDraftDefaults = (draft) => ({
  defaultValues: draft.defaultValues,
  fields: draft.fields,
  getFieldArgs: getDraftFieldArgs(draft),
});

/**
 * Get the arguments for {@link resetContent} to reset the given field of the given entry draft,
 * including the `i18n` option that applies to the field, looked up in its ancestors.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FlattenedEntryContent} args.valueMap Flattened content for the locale, where the
 * ancestors are looked up.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {InternalLocaleCode} args.locale Locale to reset the field in.
 * @param {FieldResetAction} [args.action] What to do with the field. Default: `clear`.
 * @returns {Omit<ResetContentArgs, 'content'>} Arguments.
 */
const getResetArgs = ({ draft, valueMap, ...args }) => ({
  ...args,
  defaultLocale: draft.defaultLocale,
  defaults: getDraftDefaults(draft),
  inheritedI18n: getInheritedI18nOption({
    fieldConfig: args.fieldConfig,
    getFieldArgs: getDraftFieldArgs(draft, { keyPath: args.keyPath, valueMap }),
  }),
});

/**
 * Check whether resetting the given field would change anything in the given locale.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FlattenedEntryContent} args.valueMap Flattened content for the locale.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {FieldResetAction} [args.action] What to do with the field. Default: `clear`.
 * @returns {boolean} Result.
 */
export const canResetField = (args) => {
  // A change held back by the editor goes away as well
  if (getHeldKeyPaths(args.draft, args.locale, args.keyPath).length) {
    return true;
  }

  const values = collectFieldValues(args.valueMap, args.keyPath);
  const resetValues = { ...values };

  resetContent({ ...getResetArgs(args), content: resetValues, valueMap: args.valueMap });

  return !equal(values, resetValues);
};

/**
 * Clear the value of the given field in the entry draft, or restore its default value, so the
 * user can start over. See {@link resetContent} for what that means for each field type. Resetting
 * a field in the default locale resets it in the other locales as well where it’s duplicated,
 * whether with its own `duplicate` or `sync` strategy or along with an ancestor’s, and resetting a
 * `sync` field in any other locale resets it in every locale. A field using the
 * `duplicate_if_empty` strategy is left alone in the other locales, which take the default locale’s
 * value again as soon as it’s next edited. A paired List field loses its items in the other locales
 * as well, or gets their default items, as its items are the same in every locale. See
 * {@link isPairedList}.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {InternalLocaleCode} args.locale Locale to reset the field in.
 * @param {FieldResetAction} [args.action] What to do with the field. Default: `clear`.
 */
export const resetField = (args) => {
  const { draft, locale } = args;
  const { currentValues, defaultLocale } = draft;

  clearHeldValues(draft, locale, args.keyPath);

  // The other locales are reset here rather than by the value proxy, which copies a value to them
  // as it’s written, as the proxy can’t tell which field a List item or a KeyValue pair belongs to
  suspendAutoDuplication(() => {
    const resetArgs = getResetArgs({ ...args, valueMap: currentValues[locale] });

    resetFieldInStore({
      ...resetArgs,
      valueStore: currentValues,
      getFieldArgs: getDraftFieldArgs(draft, { keyPath: args.keyPath }),
    });

    syncRestoredValues({
      ...resetArgs,
      valueStore: currentValues,
      keyPaths: [args.keyPath],
    });

    // The keys of a KeyValue field using the `duplicate_keys` i18n strategy, whether it’s the
    // reset field or one nested in it, have to be updated in the other locales as well
    if (locale === defaultLocale) {
      syncAllDuplicateKeys({
        valueStore: currentValues,
        defaultLocale,
        getFieldArgs: getDraftFieldArgs(draft),
      });
    }
  });
};

/**
 * Get the locales to reset in the given draft.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} [locale] Locale to reset. If omitted, every enabled locale.
 * @returns {InternalLocaleCode[]} Locales.
 */
const getTargetLocales = ({ currentValues, currentLocales }, locale) =>
  locale ? [locale] : Object.keys(currentValues).filter((_locale) => currentLocales[_locale]);

/**
 * Reset every field of the given value store in the given locales, except those in a hidden field
 * group and those hidden by their `condition` option: the user can’t see them, so wouldn’t know
 * their values are gone.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {LocaleContentMap} args.valueStore Value store keyed by locale, modified in place.
 * @param {Field[]} args.fields Fields of the entry.
 * @param {InternalLocaleCode[]} args.locales Locales to reset.
 * @param {InternalLocaleCode} args.defaultLocale Default locale of the entry draft.
 * @param {'clear' | 'restore'} args.action Whether to clear the values or restore the defaults.
 */
const resetAllFields = ({ draft, valueStore, fields, locales, defaultLocale, action }) => {
  // Work out what’s shown before anything is reset, which can change it
  const shownFields = locales.map((locale) =>
    fields.filter(({ name }) => isDraftFieldShown({ draft, locale, keyPath: name, valueStore })),
  );

  const defaults = getDraftDefaults(draft);

  locales.forEach((locale, index) => {
    shownFields[index].forEach((fieldConfig) => {
      resetFieldInStore({
        valueStore,
        fieldConfig,
        keyPath: fieldConfig.name,
        locale,
        defaultLocale,
        action,
        defaults,
      });
    });
  });

  syncRestoredValues({
    valueStore,
    keyPaths: [...new Set(shownFields.flat().map(({ name }) => name))],
    defaultLocale,
    defaults,
    action,
  });
};

/**
 * Check whether resetting every field of the given entry draft would change anything.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} [args.locale] Locale to reset. If omitted, every enabled locale.
 * @param {'clear' | 'restore'} [args.action] Whether to clear the values or restore the defaults.
 * Default: `clear`.
 * @returns {boolean} Result.
 */
export const canResetEntry = ({ draft, locale, action = 'clear' }) => {
  const { fields, currentValues, defaultLocale } = draft;
  const locales = getTargetLocales(draft, locale);

  // The changes held back by the editor go away as well
  if (locales.some((targetLocale) => getHeldKeyPaths(draft, targetLocale).length)) {
    return true;
  }

  /**
   * Take a plain copy of the current values, without the internal properties.
   * @returns {LocaleContentMap} Copy.
   */
  const copyValues = () =>
    Object.fromEntries(
      Object.entries(currentValues).map(([_locale, valueMap]) => [
        _locale,
        filterRealValues(valueMap),
      ]),
    );

  const values = copyValues();
  const resetValues = copyValues();

  resetAllFields({
    draft,
    valueStore: resetValues,
    fields,
    locales,
    defaultLocale,
    action,
  });

  return !equal(values, resetValues);
};

/**
 * Clear every field of the given entry draft, or restore their default values. See
 * {@link resetContent} for what that means for each field type.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} [args.locale] Locale to reset. If omitted, every enabled locale.
 * Resetting the default locale resets the fields duplicated in the other locales as well, and
 * resetting any locale resets the synced fields in every locale.
 * @param {'clear' | 'restore'} [args.action] Whether to clear the values or restore the defaults.
 * Default: `clear`.
 */
export const resetEntry = ({ draft, locale, action = 'clear' }) => {
  const { fields, currentValues, defaultLocale } = draft;
  const locales = getTargetLocales(draft, locale);

  locales.forEach((targetLocale) => {
    clearHeldValues(draft, targetLocale);
  });

  suspendAutoDuplication(() => {
    resetAllFields({ draft, valueStore: currentValues, fields, locales, defaultLocale, action });

    if (locales.includes(defaultLocale)) {
      syncAllDuplicateKeys({
        valueStore: currentValues,
        defaultLocale,
        getFieldArgs: getDraftFieldArgs(draft),
      });
    }
  });
};
