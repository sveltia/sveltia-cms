import { _ } from '@sveltia/i18n';
import { compare } from '@sveltia/utils/string';

import { listCollection } from '$lib/services/contents/collection/view/list-collection';
import { parseViewOptions } from '$lib/services/contents/collection/view/options';
import { getSortKeyLabel } from '$lib/services/contents/collection/view/sort-keys';
import {
  isValueFilter,
  isValueFilterField,
} from '$lib/services/contents/collection/view/value-filter-options';
import {
  getListedEntryValue,
  isEmptyValue,
  normalizeMultiValue,
} from '$lib/services/contents/collection/view/values';
import { getField } from '$lib/services/contents/entry/fields';
import { getRefEntries } from '$lib/services/contents/fields/relation/helpers';
import { getOptionLabelMap } from '$lib/services/contents/fields/relation/helpers/cache';
import { getFieldOptions } from '$lib/services/contents/fields/relation/helpers/field-options';
import { getOptionValue } from '$lib/services/contents/fields/select/helpers';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * Entry,
 * EntryListView,
 * InternalEntryCollection,
 * ValueFilter,
 * ValueFilterChoice,
 * ValueFilterMenu,
 * ValueFilterValue,
 * } from '$lib/types/private';
 * @import { FieldKeyPath, RelationField, SelectField, ViewFilter } from '$lib/types/public';
 */

/**
 * Largest number of choices a value filter lists in a submenu of the Filter menu. A longer list is
 * unusable there, as it can’t be searched and the menu closes after each pick, so it’s picked from
 * a dialog with a search bar instead.
 */
export const MAX_SUBMENU_CHOICES = 20;

/**
 * Get the key that tells apart the values of a value filter. A number and its string form, e.g. `1`
 * and `'1'`, have the same key, as the file format decides which is stored. All the empty values
 * have the key `null`, which stands for “no value”.
 * @param {unknown} value Stored value.
 * @returns {string | null} Key.
 */
const getValueKey = (value) => (isEmptyValue(value) ? null : String(value));

/**
 * Get the values an entry has for a field, as stored, in the locale the entry is listed in.
 * @param {Entry} entry Entry.
 * @param {InternalEntryCollection} collection Collection that the entry belongs to.
 * @param {FieldKeyPath} field Field key path.
 * @returns {ValueFilterValue[]} Values, with one item for a single-value field. It’s `[null]` if
 * the entry has no value.
 */
const getEntryValues = (entry, collection, field) => {
  const {
    name: collectionName,
    _i18n: { defaultLocale: locale },
  } = collection;

  const value = normalizeMultiValue(
    getListedEntryValue({ entry, locale, collectionName, key: field, resolveRef: false }),
  );

  if (isEmptyValue(value)) {
    return [null];
  }

  // A value of another type, such as a date in a TOML file, is compared as a string
  return [value]
    .flat()
    .map((item) => (['number', 'boolean'].includes(typeof item) ? item : String(item)));
};

/**
 * Get the usable value filters of an entry collection: the `view_filters` items with nothing but a
 * field, ignoring those whose field doesn’t exist or isn’t supported, and repeated fields.
 * @param {InternalEntryCollection} collection Entry collection.
 * @returns {ValueFilter[]} Value filters.
 */
export const getValueFilterFields = (collection) => {
  const { name: collectionName, view_filters: config } = collection;

  const { options } = /** @type {{ options: ViewFilter[] }} */ (
    parseViewOptions(config, 'filters')
  );

  /** @type {Map<FieldKeyPath, ValueFilter>} */
  const valueFilters = new Map();

  options.filter(isValueFilter).forEach(({ field, label }) => {
    const fieldConfig = getField({ collectionName, keyPath: field });

    if (!valueFilters.has(field) && fieldConfig && isValueFilterField(fieldConfig)) {
      valueFilters.set(field, {
        field,
        label: label || getSortKeyLabel({ collection, key: field }),
        fieldConfig,
      });
    }
  });

  return [...valueFilters.values()];
};

/**
 * Create a function that returns the label of a stored value. The options of a Select or Relation
 * field are looked up once, rather than for every value.
 * @param {InternalEntryCollection} collection Entry collection.
 * @param {ValueFilter} valueFilter Value filter.
 * @returns {(value: ValueFilterValue) => { label: string, order: number }} Function returning the
 * label, and the position in the list, which only differs between the values of a Select or
 * Boolean field.
 */
const createChoiceResolver = (collection, { fieldConfig }) => {
  const { widget } = fieldConfig;

  if (widget === 'select') {
    /** @type {Map<string | null, { label: string, order: number }>} */
    const options = new Map();
    const { options: configuredOptions } = /** @type {SelectField} */ (fieldConfig);

    /** @type {any[]} */ (configuredOptions).forEach((option, order) => {
      const value = getOptionValue(option);
      const key = getValueKey(value);

      if (!options.has(key)) {
        // Without a label, the empty value is left to the UI to name
        options.set(key, { label: String(option?.label || (value ?? '')), order });
      }
    });

    return (value) =>
      options.get(getValueKey(value)) ?? {
        label: value === null ? '' : String(value),
        order: Number.MAX_SAFE_INTEGER,
      };
  }

  if (widget === 'relation') {
    const relationFieldConfig = /** @type {RelationField} */ (fieldConfig);

    const labelMap = getOptionLabelMap(
      getFieldOptions({
        locale: collection._i18n.defaultLocale,
        fieldConfig: relationFieldConfig,
        getTargetEntries: getRefEntries,
      }),
    );

    // The option values are strings, while a stored value can be a number
    return (value) => ({
      label: value === null ? '' : labelMap.get(String(value)) || String(value),
      order: 0,
    });
  }

  if (widget === 'boolean') {
    const keys = ['true', 'false'];

    return (value) => {
      const key = getValueKey(value);
      const index = keys.indexOf(/** @type {string} */ (key));

      return {
        label: value === null ? '' : String(value),
        order: index === -1 ? keys.length : index,
      };
    };
  }

  return (value) => ({ label: value === null ? '' : String(value), order: 0 });
};

/**
 * Get the choices of a value filter: the distinct values the entries have for its field. The
 * choices of a Select field are in the order of its options, followed by the other values; those of
 * a Boolean field are `true` then `false`; others are sorted by label. The choice with the `null`
 * value, which stands for “no value”, comes last. Its label is empty unless it’s a Select option,
 * and the labels of Boolean values are `true` and `false`, so the UI has to localize them.
 * @param {object} args Arguments.
 * @param {Entry[]} args.entries Entries.
 * @param {InternalEntryCollection} args.collection Entry collection.
 * @param {ValueFilter} args.valueFilter Value filter.
 * @returns {ValueFilterChoice[]} Choices.
 */
export const getValueFilterChoices = ({ entries, collection, valueFilter }) => {
  const { field, fieldConfig } = valueFilter;
  const isBoolean = fieldConfig.widget === 'boolean';
  /** @type {Map<string | null, ValueFilterValue>} */
  const values = new Map();

  entries.forEach((entry) => {
    getEntryValues(entry, collection, field).forEach((value) => {
      const key = getValueKey(value);

      if (!values.has(key)) {
        values.set(key, isBoolean && (key === 'true' || key === 'false') ? key === 'true' : value);
      }
    });
  });

  if (!values.size) {
    return [];
  }

  const resolve = createChoiceResolver(collection, valueFilter);

  return (
    [...values.values()]
      .map((value) => ({ value, ...resolve(value) }))
      .sort(
        (a, b) =>
          Number(a.value === null) - Number(b.value === null) ||
          a.order - b.order ||
          compare(a.label, b.label),
      )
      // The key is only empty for `null`, as an empty string is no value either
      .map(({ value, label }) => ({ key: getValueKey(value) ?? '', value, label }))
  );
};

/**
 * Get the values picked in a value filter.
 * @param {EntryListView} view View.
 * @param {FieldKeyPath} field Field key path. It can be the name of a built-in object property.
 * @returns {ValueFilterValue[]} Picked values.
 */
const getPickedValues = ({ valueFilters = {} }, field) =>
  Object.hasOwn(valueFilters, field) ? valueFilters[field] : [];

/**
 * Filter entries by the values picked in the value filters. An entry matches if it has any of the
 * picked values of each field. A field is ignored if it’s not a usable value filter of the
 * collection, or none of its picked values is found in the unfiltered entries, e.g. a saved value
 * that has since been removed from every entry, which would otherwise hide all of them.
 * @param {Entry[]} entries Entries to be filtered.
 * @param {InternalEntryCollection} collection Entry collection.
 * @param {Record<FieldKeyPath, ValueFilterValue[]> | undefined} valueFilters Picked values.
 * @param {Entry[]} [unfilteredEntries] All the listed entries before any filter is applied, which
 * the picked values are looked for in.
 * @returns {Entry[]} Filtered entries, or the given array as is if no filter applies.
 */
export const filterEntriesByValues = (
  entries,
  collection,
  valueFilters,
  unfilteredEntries = entries,
) => {
  if (!valueFilters) {
    return entries;
  }

  const matchers = getValueFilterFields(collection).flatMap(({ field }) => {
    const keys = new Set(getPickedValues({ valueFilters }, field).map(getValueKey));

    /**
     * Check whether an entry has any of the picked values of the field.
     * @param {Entry} entry Entry.
     * @returns {boolean} Result.
     */
    const matches = (entry) =>
      getEntryValues(entry, collection, field).some((value) => keys.has(getValueKey(value)));

    return keys.size && unfilteredEntries.some(matches) ? [matches] : [];
  });

  return matchers.length
    ? entries.filter((entry) => matchers.every((matches) => matches(entry)))
    : entries;
};

/**
 * Check whether a value of a value filter is picked in the view.
 * @param {EntryListView} view View.
 * @param {FieldKeyPath} field Field key path.
 * @param {ValueFilterValue} value Value.
 * @returns {boolean} Result.
 */
export const isValueSelected = (view, field, value) =>
  getPickedValues(view, field).some((item) => getValueKey(item) === getValueKey(value));

/**
 * Set all the picked values of a value filter, replacing the earlier ones.
 * @param {EntryListView} view View.
 * @param {FieldKeyPath} field Field key path.
 * @param {ValueFilterValue[]} values Picked values. The field is removed if it’s empty.
 * @returns {EntryListView} New view.
 */
export const setValueFilter = (view, field, values) => {
  const { valueFilters = {}, ...rest } = view;
  const { [field]: _current, ...others } = valueFilters;
  const newValueFilters = values.length ? { ...others, [field]: values } : others;

  return Object.keys(newValueFilters).length ? { ...rest, valueFilters: newValueFilters } : rest;
};

/**
 * Pick a value of a value filter, or unpick it if it’s already picked.
 * @param {EntryListView} view View.
 * @param {FieldKeyPath} field Field key path.
 * @param {ValueFilterValue} value Value.
 * @returns {EntryListView} New view.
 */
export const toggleValueFilter = (view, field, value) => {
  const selected = getPickedValues(view, field);

  return setValueFilter(
    view,
    field,
    isValueSelected(view, field, value)
      ? selected.filter((item) => getValueKey(item) !== getValueKey(value))
      : [...selected, value],
  );
};

/**
 * Get the choices of a value filter that are picked in the view. A picked value that no entry has
 * anymore isn’t among the choices.
 * @param {EntryListView} view View.
 * @param {ValueFilterMenu} menu Value filter.
 * @returns {ValueFilterChoice[]} Picked choices.
 */
export const getSelectedChoices = (view, { field, choices }) =>
  choices.filter(({ value }) => isValueSelected(view, field, value));

/**
 * Get the localized label of a choice.
 * @param {ValueFilterMenu} menu Value filter.
 * @param {ValueFilterChoice} choice Choice.
 * @returns {string} Label.
 */
export const getChoiceLabel = ({ fieldConfig }, { value, label }) => {
  if (fieldConfig.widget === 'boolean' && typeof value === 'boolean') {
    return _(`boolean.${value}`);
  }

  // A Select option can give a label to the empty value
  return value === null && !label ? _('sort_keys.none') : label;
};

/**
 * Clear both the fixed filters and the value filters of a view.
 * @param {EntryListView} view View.
 * @returns {EntryListView} New view. `filters` is left as an empty array rather than removed, so
 * the configured default filter doesn’t come back.
 */
export const clearFilters = (view) => {
  const { valueFilters: _valueFilters, ...rest } = view;

  return { ...rest, filters: [] };
};

/**
 * Value filters of the selected entry collection. Empty for a file/singleton collection.
 * @type {{ readonly current: ValueFilter[] }}
 */
export const valueFilterFields = createDerivedState(() => {
  const collection = listCollection.current;

  return collection?._type === 'entry' ? getValueFilterFields(collection) : [];
});
