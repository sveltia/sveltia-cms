/**
 * Sort the items of the List fields with the `sort_by` option in an entry draft.
 */

import { isObject } from '@sveltia/utils/object';

import { getVisibleValues } from '$lib/services/contents/draft/conditions';
import { updateListField } from '$lib/services/contents/draft/update/list';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import { getSubtree } from '$lib/services/contents/entry/subtree';
import { getListFieldInfo } from '$lib/services/contents/fields/list/helpers';
import { sortListItems } from '$lib/services/contents/fields/list/mutations';
import { hasDuplicatedSubField } from '$lib/services/contents/fields/list/pairing';
import { getSortedOrder } from '$lib/services/contents/fields/list/sort';
import { isFieldMirrored, isFieldTranslatable } from '$lib/services/contents/i18n/fields';
import { getInheritedI18nOption } from '$lib/services/contents/i18n/shared-values';
import { getOrCreate } from '$lib/services/utils/cache';
import { isNumeric } from '$lib/services/utils/number';

/**
 * @import {
 * DraftValueStoreKey,
 * EntryDraft,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, ListField } from '$lib/types/public';
 */

/**
 * Check whether the items of a List field line up across the locales by their position, because
 * they’re shared or paired, so they have to be sorted the same way in every locale.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {GetFieldArgs} args.getFieldArgs Arguments for the `getField` function, including the key
 * path of the list.
 * @returns {boolean} Result.
 */
export const isSharedList = ({ fieldConfig, getFieldArgs }) => {
  const i18n = getInheritedI18nOption({ fieldConfig, getFieldArgs });

  return isFieldMirrored(i18n) || (isFieldTranslatable(i18n) && hasDuplicatedSubField(fieldConfig));
};

/**
 * Function reading the items of a list without changing the content, unlike `getItemList()`. With
 * the `visible` option, the values of hidden subfields are left out.
 * @typedef {(locale: InternalLocaleCode, keyPath: FieldKeyPath, options?: { visible?: boolean }) =>
 * any[]} ItemReader
 */

/**
 * Create a function to read the items of the lists at a nesting level. The content is only gone
 * through once for all of them, as an entry can have a list in every item of another list. Sorting
 * a list doesn’t change the others at the same level, so the function can be used until they’re all
 * sorted.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {DraftValueStoreKey} args.valueStoreKey Key of the values in the draft.
 * @param {number} args.depth Number of segments in the key paths of the lists.
 * @returns {ItemReader} Function.
 */
const createItemReader = ({ draft, valueStoreKey, depth }) => {
  /** @type {Map<string, Map<FieldKeyPath, [FieldKeyPath, any][]>>} */
  const cache = new Map();

  return (locale, keyPath, { visible = false } = {}) => {
    // The conditions are for the fields of the entry, not those of a rich text editor component
    const visibleOnly = visible && valueStoreKey === 'currentValues';

    const entryMap = getOrCreate(cache, `${locale}:${visibleOnly}`, () => {
      const content = draft[valueStoreKey][locale] ?? {};

      return Map.groupBy(
        Object.entries(visibleOnly ? getVisibleValues(draft, locale, content) : content),
        ([key]) => key.split('.').slice(0, depth).join('.'),
      );
    });

    const entries = entryMap.get(keyPath) ?? [];

    // A value that isn’t a list, e.g. a map in a file edited outside the CMS, has no items to sort.
    // One with numeric keys looks like a list without its placeholder
    if (entries.some(([key, value]) => key === keyPath && isObject(value))) {
      return [];
    }

    const items = getSubtree(
      Object.fromEntries(entries.filter(([key]) => key !== keyPath)),
      keyPath,
    );

    return Array.isArray(items) ? items : [];
  };
};

/**
 * Get the locales with the same List field at the key path as the given one. A variable type can
 * differ between the locales, giving another field at the same key path.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {DraftValueStoreKey} args.valueStoreKey Key of the values in the draft.
 * @param {FieldKeyPath} args.keyPath Key path of the list.
 * @param {InternalLocaleCode} args.locale Locale the list is in.
 * @returns {InternalLocaleCode[]} Locales.
 */
export const getListLocales = ({ draft, valueStoreKey, keyPath, locale }) => {
  const valueStore = draft[valueStoreKey];

  /**
   * Get the field at the key path in a locale.
   * @param {InternalLocaleCode} targetLocale Locale.
   * @returns {Field | undefined} Field.
   */
  const getListField = (targetLocale) =>
    getField(getDraftFieldArgs(draft, { keyPath, valueMap: valueStore[targetLocale] }));

  const field = getListField(locale);

  return Object.keys(valueStore).filter((targetLocale) => getListField(targetLocale) === field);
};

/**
 * Sort the items of a List field. A list whose items are shared or paired across the locales is
 * sorted by the values in the default locale, with the same order applied to every locale.
 * Otherwise each of the given locales is sorted by its own values.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FieldKeyPath} args.keyPath Key path of the list.
 * @param {ListField} args.fieldConfig List field configuration.
 * @param {InternalLocaleCode[]} args.locales Locales to be sorted: only the one being edited for a
 * list that isn’t shared, and every locale holding the field for a shared one.
 * @param {boolean} args.shared Whether the items are shared or paired across the locales.
 * @param {DraftValueStoreKey} [args.valueStoreKey] Key of the values in the draft.
 * @param {ItemReader} [args.readItems] Function to read the items, shared by the lists at the same
 * nesting level.
 */
export const sortDraftList = ({
  draft,
  keyPath,
  fieldConfig,
  locales,
  shared,
  valueStoreKey = 'currentValues',
  readItems = createItemReader({ draft, valueStoreKey, depth: keyPath.split('.').length }),
}) => {
  const { defaultLocale } = draft;
  const tagItems = !getListFieldInfo(fieldConfig).hasSingleSubField;

  /**
   * Get the order of the items in a locale. A subfield hidden by its `condition` option isn’t
   * saved, so its value is left out, or the order would change once the entry is opened again. The
   * items are still counted from all the values, as one can have nothing but hidden subfields.
   * @param {InternalLocaleCode} locale Locale.
   * @returns {number[] | undefined} See {@link getSortedOrder}.
   */
  const getOrder = (locale) => {
    const visibleItems = readItems(locale, keyPath, { visible: true });

    return getSortedOrder({
      fieldConfig,
      items: readItems(locale, keyPath).map((_item, index) => visibleItems[index]),
      locale,
    });
  };

  /**
   * Apply an order to the list in a locale.
   * @param {InternalLocaleCode} locale Locale.
   * @param {number[]} order Current indexes of the items in the new order.
   */
  const apply = (locale, order) => {
    updateListField({
      draft,
      locale,
      valueStoreKey,
      keyPath,
      /**
       * Reorder the items.
       * @param {Parameters<Parameters<typeof updateListField>[0]['manipulate']>[0]} target Items
       * and their expander states.
       */
      manipulate: (target) => {
        sortListItems(target, { order, keyPath, tagItems });
      },
    });
  };

  if (!shared) {
    locales.forEach((locale) => {
      const order = getOrder(locale);

      if (order) {
        apply(locale, order);
      }
    });

    return;
  }

  const order = getOrder(defaultLocale);

  if (!order) {
    return;
  }

  const targets = locales
    .map((locale) => {
      const { length } = readItems(locale, keyPath);
      // A locale can have fewer items than the default locale
      const sharedOrder = order.filter((index) => index < length);
      const aligned = sharedOrder.every((index, position) => order[position] === index);
      // Or more, which have no counterpart to follow, so they stay at the end
      const localeOrder = [...sharedOrder, ...[...Array(length).keys()].slice(order.length)];

      return { locale, length, localeOrder, aligned };
    })
    .filter(({ length }) => length);

  // If an item missing in a locale would move before one it has, the rest of its items would no
  // longer line up with those of the default locale, so leave every locale as it is
  if (targets.every(({ aligned }) => aligned)) {
    targets.forEach(({ locale, localeOrder }) => {
      apply(locale, localeOrder);
    });
  }
};

/**
 * Get the key paths that have numbered items under them in any locale, the innermost first.
 * @param {FlattenedEntryContent[]} valueMaps Flattened content of the locales.
 * @returns {FieldKeyPath[]} Key paths.
 */
const getItemListKeyPaths = (valueMaps) => {
  /** @type {Set<FieldKeyPath>} */
  const keyPaths = new Set();

  valueMaps.forEach((valueMap) => {
    Object.keys(valueMap).forEach((key) => {
      const segments = key.split('.');

      segments.forEach((segment, index) => {
        if (index && isNumeric(segment)) {
          keyPaths.add(segments.slice(0, index).join('.'));
        }
      });
    });
  });

  return [...keyPaths].sort((a, b) => b.split('.').length - a.split('.').length);
};

/**
 * Sort every List field with the `sort_by` option in the draft’s current values, including those
 * nested in objects, list items and variable types. The innermost lists are sorted first. Lists in
 * rich text editor components, whose values are stored in the Markdown, aren’t covered.
 * @param {EntryDraft} draft Draft to mutate in place.
 */
export const sortDraftLists = (draft) => {
  const { currentValues, defaultLocale } = draft;
  const locales = Object.keys(currentValues);
  /** @type {Map<number, ItemReader>} */
  const readers = new Map();

  getItemListKeyPaths(Object.values(currentValues)).forEach((keyPath) => {
    /**
     * Get the arguments to look up the list in a locale.
     * @param {InternalLocaleCode} locale Locale.
     * @returns {GetFieldArgs} Arguments.
     */
    const getArgs = (locale) =>
      getDraftFieldArgs(draft, { keyPath, valueMap: currentValues[locale] });

    // A variable type can differ between the locales, giving another field at the same key path
    /** @type {Map<Field, InternalLocaleCode[]>} */
    const lists = Map.groupBy(
      locales,
      (locale) => /** @type {Field} */ (getField(getArgs(locale))),
    );

    lists.forEach((listLocales, fieldConfig) => {
      const listConfig = /** @type {ListField} */ (fieldConfig);

      if (listConfig?.widget !== 'list' || !listConfig.sort_by) {
        return;
      }

      const shared = isSharedList({ fieldConfig, getFieldArgs: getArgs(listLocales[0]) });

      // A shared list is sorted once, along with the default locale
      if (!shared || listLocales.includes(defaultLocale)) {
        const depth = keyPath.split('.').length;

        sortDraftList({
          draft,
          keyPath,
          fieldConfig: listConfig,
          locales: listLocales,
          shared,
          // The deeper lists have all been sorted by the time a level is first read
          readItems: getOrCreate(readers, depth, () =>
            createItemReader({ draft, valueStoreKey: 'currentValues', depth }),
          ),
        });
      }
    });
  });
};
