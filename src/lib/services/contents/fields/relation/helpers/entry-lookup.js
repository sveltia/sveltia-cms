/**
 * The lookup tables of referenced entries by value. The function building the options of an entry
 * is passed in, as the module it comes from uses the tables too.
 */

import { getOptionItemKeyPath } from '$lib/services/contents/fields/relation/helpers/cache';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { Entry, InternalLocaleCode, RelationOption } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

/**
 * @typedef {object} ReferencedItem
 * @property {Entry} refEntry Referenced entry.
 * @property {string} [itemKeyPath] Key path of the list item the value stands for, e.g. `cities.2`,
 * if the `value_field` template refers to a List field.
 */

/**
 * Cache of {@link buildEntryLookup} results, keyed by the entry list they index, or the only entry
 * of a referenced file, then by the Relation field config, then by locale.
 * @type {WeakMap<Entry | Entry[], WeakMap<RelationField, Map<InternalLocaleCode, Map<any,
 * ReferencedItem>>>>}
 */
const lookupCache = new WeakMap();

/**
 * Get a lookup table of the given referenced entries by the value a Relation field stores. The
 * table is built once per entry list, field and locale, instead of the list being scanned for every
 * value.
 * @param {object} args Arguments.
 * @param {Entry[]} args.entries Referenced entries.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {RelationField} args.fieldConfig Relation field config.
 * @param {(args: { locale: InternalLocaleCode, fieldConfig: RelationField, refEntry: Entry }) =>
 * RelationOption[]} args.getEntryOptions Function building the options of an entry.
 * @returns {Map<any, ReferencedItem>} Items by value. When several entries share a value, the first
 * one is kept.
 */
export const buildEntryLookup = ({ entries, locale, fieldConfig, getEntryOptions }) =>
  getOrCreate(
    getOrCreate(
      // The list holding the entry of a referenced file is put together on each call
      getOrCreate(
        lookupCache,
        fieldConfig.file && entries.length === 1 ? entries[0] : entries,
        () => new WeakMap(),
      ),
      fieldConfig,
      () => new Map(),
    ),
    locale,
    () => {
      /** @type {Map<any, ReferencedItem>} */
      const lookup = new Map();

      entries.forEach((refEntry) => {
        // A `value_field` referencing a list field gives one value per list item
        getEntryOptions({ locale, fieldConfig, refEntry }).forEach((option) => {
          if (!lookup.has(option.value)) {
            lookup.set(option.value, { refEntry, itemKeyPath: getOptionItemKeyPath(option) });
          }
        });
      });

      return lookup;
    },
  );
