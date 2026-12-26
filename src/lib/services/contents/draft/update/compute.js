import { getVisibleValues, isDraftFieldHidden } from '$lib/services/contents/draft/conditions';
import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { getListItemIndexes, indexListItems } from '$lib/services/contents/entry/content-index';
import { hasKeyPath } from '$lib/services/contents/entry/key-paths';
import { getComputedValue, hasVolatileTag } from '$lib/services/contents/fields/compute/helpers';
import { getListFieldInfo } from '$lib/services/contents/fields/list/helpers';
import { getFlatSubFields, someSubField } from '$lib/services/contents/fields/list/subfields';
import { COMPONENT_NAME_PREFIX_REGEX } from '$lib/services/contents/fields/rich-text';
import { getComponentDef } from '$lib/services/contents/fields/rich-text/components/definitions';
import { isFieldUnsettable } from '$lib/services/contents/fields/unset';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { isFieldLocalized } from '$lib/services/contents/i18n/fields';
import { addSharedValues } from '$lib/services/contents/i18n/shared-values';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import {
 * DraftValueStoreKey,
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * ListItemIndex,
 * } from '$lib/types/private';
 * @import {
 * ComputeField,
 * Field,
 * FieldKeyPath,
 * ListField,
 * ListFieldWithSubField,
 * } from '$lib/types/public';
 */

/**
 * A Compute field found in the content, paired with the key path it occupies.
 * @typedef {object} ComputeFieldInfo
 * @property {FieldKeyPath} keyPath Key path of the field.
 * @property {ComputeField} fieldConfig Field configuration.
 */

/**
 * @typedef {object} CollectArgs
 * @property {Field} field Field configuration.
 * @property {FieldKeyPath} keyPath Key path the field occupies.
 * @property {FlattenedEntryContent} valueMap Flattened entry content.
 * @property {() => ListItemIndex} getIndex Get the index of the list items in the content. The
 * index is only built once a list is actually reached, so a Compute field that sits outside one
 * costs no scan at all.
 * @property {ComputeFieldInfo[]} results Collected fields, appended to in place.
 * @property {InternalLocaleCode} [locale] Locale of the content.
 */

/**
 * Maximum number of times the Compute fields are resolved when the entry is saved. A field
 * referring to a later one needs another pass, while fields referring to each other never settle.
 */
const MAX_SAVE_PASSES = 10;
/**
 * Cache of {@link containsComputeField} results, keyed by the field configuration. Configurations
 * are stable objects, so each one is answered once per session rather than on every draft update.
 * @type {WeakMap<Field, boolean>}
 */
const computeFieldCacheMap = new WeakMap();

/**
 * Check whether the given field is a Compute field or holds one anywhere below it. Unlike
 * {@link collectFromField}, this only looks at the configuration, so every branch of a variable
 * type field is visited and the answer holds for the whole session.
 * @param {Field} field Field configuration.
 * @returns {boolean} Result.
 */
const containsComputeField = (field) =>
  someSubField(field, ({ widget }) => widget === 'compute', computeFieldCacheMap);

/**
 * Collect the Compute fields in the given field, which may be one itself or hold some below it.
 * @param {CollectArgs} args Arguments.
 */
const collectFromField = (args) => {
  const { field, keyPath, valueMap, getIndex, results, locale } = args;

  // Stop before descending into a subtree the configuration says holds nothing to compute. This is
  // what keeps an entry’s other content — a long list of plain fields, say — out of the walk
  if (!containsComputeField(field)) {
    return;
  }

  const { widget: fieldType = 'string' } = field;

  if (fieldType === 'compute') {
    results.push({ keyPath, fieldConfig: /** @type {ComputeField} */ (field) });

    return;
  }

  if (fieldType === 'object') {
    // A `null` value means the optional Object field is collapsed, so it holds no sub-values
    if (valueMap[keyPath] === null) {
      return;
    }

    // With the `unset_optional_fields` output option, an object left unset isn’t added for a value
    // to be computed in it
    if (
      locale &&
      isFieldUnsettable({ fieldConfig: field, keyPath, locale }) &&
      !hasKeyPath(valueMap, keyPath)
    ) {
      return;
    }

    (getFlatSubFields(field, valueMap, keyPath) ?? []).forEach((subField) => {
      collectFromField({ ...args, field: subField, keyPath: `${keyPath}.${subField.name}` });
    });

    return;
  }

  // Only a List field is left: the guard above lets nothing else with sub-fields through, and a
  // simple List field holding primitives can’t contain a Compute field either
  const listField = /** @type {ListField} */ (field);
  const { hasSingleSubField } = getListFieldInfo(listField);

  getListItemIndexes(getIndex(), keyPath).forEach((itemIndex) => {
    const itemKeyPath = `${keyPath}.${itemIndex}`;

    // The single sub-field of a List field occupies the item’s own key path, with no name of its
    // own appended to it
    if (hasSingleSubField) {
      collectFromField({
        ...args,
        field: /** @type {ListFieldWithSubField} */ (listField).field,
        keyPath: itemKeyPath,
      });

      return;
    }

    (getFlatSubFields(listField, valueMap, itemKeyPath) ?? []).forEach((subField) => {
      collectFromField({ ...args, field: subField, keyPath: `${itemKeyPath}.${subField.name}` });
    });
  });
};

/**
 * Collect the Compute fields in the given field list, descending into the Object fields and list
 * items that exist in the content.
 *
 * The fields are found from the configuration rather than from the content’s key paths, so a
 * Compute field is picked up even before it holds anything — which is the case for a field added to
 * the configuration after the entry was written, and for one inside a rich text editor component,
 * where missing values are deliberately not filled in.
 * @param {object} args Arguments.
 * @param {Field[]} args.fields Field list.
 * @param {FlattenedEntryContent} args.valueMap Flattened entry content.
 * @param {() => ListItemIndex} args.getIndex Get the index of the list items in the content.
 * @param {string} [args.keyPathPrefix] Key path prefix of the containing object, including its
 * trailing separator, e.g. `body:c12:` for a rich text editor component. Empty at the top level.
 * @param {InternalLocaleCode} [args.locale] Locale of the content, to leave out the objects left
 * unset in it. Not for a rich text editor component, whose fields are always set.
 * @returns {ComputeFieldInfo[]} Collected fields.
 */
export const collectComputeFields = ({
  fields,
  valueMap,
  getIndex,
  keyPathPrefix = '',
  locale,
}) => {
  /** @type {ComputeFieldInfo[]} */
  const results = [];

  fields.forEach((field) => {
    collectFromField({
      field,
      keyPath: `${keyPathPrefix}${field.name}`,
      valueMap,
      getIndex,
      results,
      locale,
    });
  });

  return results;
};

/**
 * Collect the Compute fields within the rich text editor components stored in the given content.
 *
 * Unlike an entry’s own fields, these aren’t known from the collection configuration: each
 * component instance records the component it was created from under its own key path prefix, and
 * the fields come from that component’s definition.
 * @param {FlattenedEntryContent} valueMap Flattened content of the `extraValues` store.
 * @param {() => ListItemIndex} getIndex Get the index of the list items in the content.
 * @returns {ComputeFieldInfo[]} Collected fields.
 */
export const collectComponentComputeFields = (valueMap, getIndex) => {
  /** @type {ComputeFieldInfo[]} */
  const results = [];
  /** @type {Set<string>} */
  const visitedPrefixes = new Set();

  Object.keys(valueMap).forEach((key) => {
    const [keyPathPrefix] = key.match(COMPONENT_NAME_PREFIX_REGEX) ?? [];

    if (keyPathPrefix === undefined || visitedPrefixes.has(keyPathPrefix)) {
      return;
    }

    visitedPrefixes.add(keyPathPrefix);

    const { fields } = getComponentDef(valueMap[`${keyPathPrefix}__sc_component_name`]) ?? {};

    if (fields) {
      results.push(...collectComputeFields({ fields, valueMap, getIndex, keyPathPrefix }));
    }
  });

  return results;
};

/**
 * Check whether a field’s value has to be computed for the given locale. This mirrors the condition
 * under which the editor shows the field: a field that can’t be edited in a locale doesn’t hold a
 * value there either, and writing one would add it to the saved file. A field using the `sync` i18n
 * strategy is only computed in the default locale, from which the value is copied to the others:
 * computed in each locale from a translatable field, it would be copied back and forth for good.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {InternalLocaleCode} args.defaultLocale Default locale code.
 * @param {boolean} args.i18nEnabled Whether i18n is enabled for the collection.
 * @returns {boolean} Result.
 */
const isLocaleTarget = ({ fieldConfig, locale, defaultLocale, i18nEnabled }) =>
  locale === defaultLocale ||
  (i18nEnabled && isFieldLocalized(fieldConfig.i18n) && fieldConfig.i18n !== 'sync');

/**
 * Key paths of the fields using a volatile tag in the rich text editor components inserted since
 * the draft was opened, keyed by the value map holding them.
 * @type {WeakMap<FlattenedEntryContent, Set<FieldKeyPath>>}
 */
const insertedFieldMap = new WeakMap();

/**
 * Check whether a Compute field using a volatile tag has to be resolved now. In a new entry, it’s
 * resolved live. In an existing entry, it’s only resolved when the entry is saved, so opening the
 * entry doesn’t change it.
 *
 * The values of a rich text editor component are saved with the document text, which a value
 * written during a save is too late for. So a field in one is resolved live once the component is
 * inserted, and left as it is in a component the document already had.
 * @param {object} args Arguments.
 * @param {DraftValueStoreKey} args.valueStoreKey Key the values are stored under.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {any} args.value Current value of the field.
 * @param {FlattenedEntryContent} args.target Value map of the draft holding the value.
 * @param {boolean} args.isNew Whether the draft is for a new entry.
 * @param {boolean} args.saving Whether the values are being resolved to save the entry.
 * @returns {boolean} Result.
 */
const isVolatileFieldDue = ({ valueStoreKey, keyPath, value, target, isNew, saving }) => {
  if (valueStoreKey !== 'extraValues') {
    return isNew || saving;
  }

  if (saving) {
    return false;
  }

  if (isNew) {
    return true;
  }

  const insertedFields = getOrCreate(insertedFieldMap, target, () => new Set());

  // A new component starts with an empty string, while a field missing from the document, such as
  // one added to the component later, has no value at all
  if (value === '') {
    insertedFields.add(keyPath);
  }

  return insertedFields.has(keyPath);
};

/**
 * Resolve every Compute field in the given locale’s content and write the results back. The content
 * is modified in place.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {DraftValueStoreKey} args.valueStoreKey Key the values are stored under.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {FlattenedEntryContent} args.valueMap Flattened entry content for the locale, a snapshot
 * the values are read from.
 * @param {FlattenedEntryContent} args.target Value map of the draft to write the values to.
 * @param {boolean} args.saving Whether the values are being resolved to save the entry.
 * @param {Date} args.date Current time.
 * @returns {boolean} Whether any value has changed.
 */
const updateLocaleComputedValues = ({
  draft,
  valueStoreKey,
  locale,
  valueMap,
  target,
  saving,
  date,
}) => {
  const { collectionName, fileName, fields, isIndexFile, isNew } = draft;
  const { i18nEnabled, defaultLocale } = getDraftI18nConfig(draft);
  /** @type {ListItemIndex | undefined} */
  let index;

  /**
   * Get the index of the list items in the content, building it on first use.
   * @returns {ListItemIndex} Index.
   */
  const getIndex = () => {
    index ??= indexListItems(valueMap);

    return index;
  };

  const computeFields =
    valueStoreKey === 'extraValues'
      ? collectComponentComputeFields(valueMap, getIndex)
      : collectComputeFields({ fields, valueMap, getIndex, locale });

  // Nothing to resolve, e.g. in a rich text field that holds no editor component with a Compute
  // field, so the values aren’t prepared either
  if (!computeFields.length) {
    return false;
  }

  let changed = false;

  /**
   * The entry’s values in the locale. In another locale than the default, the fields that aren’t
   * localized, which only hold a value in the default locale, are added, so a Compute field
   * referring to one gets the same value in every locale. The values of fields hidden by their
   * `condition` option are left out, as they aren’t saved: the result would otherwise change once
   * the entry is opened again.
   * @type {FlattenedEntryContent}
   */
  const entryValues = getVisibleValues(
    draft,
    locale,
    addSharedValues({
      getFieldArgs: { collectionName, fileName, isIndexFile },
      locale,
      defaultLocale,
      content: valueStoreKey === 'extraValues' ? getValueMapSnapshot(draft, locale) : valueMap,
      defaultContent: getValueMapSnapshot(draft, defaultLocale),
    }),
  );

  /**
   * Values to compute the fields from: the snapshot, until a field changes.
   * @type {FlattenedEntryContent}
   */
  let values = valueStoreKey === 'extraValues' ? valueMap : entryValues;

  computeFields.forEach(({ keyPath, fieldConfig }) => {
    if (
      hasVolatileTag(fieldConfig.value) &&
      !isVolatileFieldDue({ valueStoreKey, keyPath, value: values[keyPath], target, isNew, saving })
    ) {
      return;
    }

    // A field hidden by its `condition` option has no value, or it would be changed just by opening
    // the entry, as the value isn’t saved. It’s computed once the field is shown
    if (
      valueStoreKey !== 'extraValues' &&
      isDraftFieldHidden({ draft, locale, keyPath, valueMap: values })
    ) {
      return;
    }

    // The values of a rich text editor component belong to the document text, which is edited in
    // every locale the parent field is, so the entry’s own locale rules don’t apply to them
    if (
      valueStoreKey !== 'extraValues' &&
      !isLocaleTarget({ fieldConfig, locale, defaultLocale, i18nEnabled })
    ) {
      return;
    }

    const value = getComputedValue({
      fieldConfig,
      keyPath,
      locale,
      valueMap: values,
      collectionName,
      fileName,
      isIndexFile,
      uuidCacheKey: target,
      date,
      // A field of a rich text editor component can refer to the component’s other fields as well
      // as to the entry’s fields
      ...(valueStoreKey === 'extraValues'
        ? {
            // Every key path collected from the store starts with a component’s prefix
            keyPathPrefix: /** @type {RegExpMatchArray} */ (
              keyPath.match(COMPONENT_NAME_PREFIX_REGEX)
            )[0],
            entryValueMap: entryValues,
          }
        : {}),
    });

    if (values[keyPath] !== value) {
      target[keyPath] = value;
      // A Compute field can refer to another one, which is resolved first, so the value is updated
      // in a copy of the snapshot as well. The snapshot is shared, so it’s left as it is
      values = values === valueMap ? { ...valueMap } : values;
      values[keyPath] = value;
      changed = true;
    }
  });

  return changed;
};

/**
 * Resolve every Compute field in the given entry draft once, in every locale, and write the results
 * back.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {boolean} args.saving Whether the values are being resolved to save the entry.
 * @param {Date} args.date Current time.
 * @returns {boolean} Whether any value has changed.
 */
const updateComputedValuesOnce = ({ draft, saving, date }) => {
  const { currentLocales, fields } = draft;
  let changed = false;

  /** @type {DraftValueStoreKey[]} */ (['currentValues', 'extraValues']).forEach(
    (valueStoreKey) => {
      // The entry’s own fields are known up front, so an entry configured without a Compute field
      // skips the content walk entirely. A rich text editor component’s fields aren’t, but nothing
      // has to be walked while the document holds no component either
      if (valueStoreKey === 'currentValues' && !fields.some(containsComputeField)) {
        return;
      }

      Object.entries(draft[valueStoreKey]).forEach(([locale, target]) => {
        // The values are read from the shared snapshot, rather than through the draft’s value map,
        // whose every read is tracked and whose keys are listed by a proxy trap
        const valueMap = getValueMapSnapshot(draft, locale, valueStoreKey);

        if (!currentLocales[locale] || !Object.keys(valueMap).length) {
          return;
        }

        if (
          updateLocaleComputedValues({
            draft,
            valueStoreKey,
            locale,
            valueMap,
            target,
            saving,
            date,
          })
        ) {
          changed = true;
        }
      });
    },
  );

  return changed;
};

/**
 * Resolve every Compute field in the given entry draft and write the results back.
 *
 * A Compute field derives its value from the rest of the content, so it has to be resolved again
 * whenever anything changes — including a change the user can’t see, such as a list item removed
 * while its parent is collapsed, which shifts the index of every item below it. That’s why the
 * draft is walked here rather than letting each field editor compute its own value: an editor only
 * runs while it’s rendered, and neither a collapsed list item nor one that has yet to be scrolled
 * into view renders its fields.
 *
 * A value is written only when it actually changes, so an effect calling this settles on the next
 * run instead of looping. A `{{datetime}}` value is truncated to the minute, so it changes again no
 * sooner than the next minute.
 *
 * A field using a volatile tag (see {@link hasVolatileTag}) is resolved live in a new entry, but in
 * an existing one only when it’s saved; see {@link isVolatileFieldDue}. A save also repeats the
 * passes until nothing changes, so a field referring to a later one isn’t saved stale.
 * @param {EntryDraft} draft Entry draft.
 * @param {object} [options] Options.
 * @param {boolean} [options.saving] Whether the values are being resolved to save the entry.
 * @returns {boolean} Whether any value has changed.
 */
export const updateComputedValues = (draft, { saving = false } = {}) => {
  // Every field, in every pass, sees the same current time
  const date = new Date();
  let changed = false;

  for (let pass = 0; pass < (saving ? MAX_SAVE_PASSES : 1); pass += 1) {
    if (!updateComputedValuesOnce({ draft, saving, date })) {
      break;
    }

    changed = true;
  }

  return changed;
};
