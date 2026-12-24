import {
  getEntryOptions,
  getRefEntries,
  withPendingEntries,
} from '$lib/services/contents/fields/relation/helpers';
import { getOptionItemKeyPath } from '$lib/services/contents/fields/relation/helpers/cache';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { Entry, InternalLocaleCode, UnlistedEntry } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

/**
 * @typedef {object} ReferencedItem
 * @property {Entry} refEntry Referenced entry.
 * @property {string} [itemKeyPath] Key path of the list item the value stands for, e.g. `cities.2`,
 * if the `value_field` template refers to a List field.
 */

/**
 * Cache of {@link getReferencedEntryLookup} results, keyed by the entry list they index, or the
 * only entry of a referenced file, then by the Relation field config, then by locale.
 * @type {WeakMap<Entry | Entry[], WeakMap<RelationField, Map<InternalLocaleCode, Map<any,
 * ReferencedItem>>>>}
 */
const lookupCache = new WeakMap();

/**
 * Get a lookup table of the given referenced entries by the value a Relation field stores. The
 * values are resolved with the field’s `value_field` template the same way as the field’s options,
 * so a template like `{{locale}}/{{slug}}` or `{{fields.name.first}}` matches the stored values.
 * The table is built once per entry list, field and locale, instead of the list being scanned for
 * every value.
 * @param {Entry[]} entries Referenced entries.
 * @param {InternalLocaleCode} locale Locale code.
 * @param {RelationField} fieldConfig Relation field config.
 * @returns {Map<any, ReferencedItem>} Items by value. When several entries share a value, the first
 * one is kept.
 */
export const getReferencedEntryLookup = (entries, locale, fieldConfig) =>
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

/**
 * Find what a Relation field value refers to.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Relation field config.
 * @param {any} args.value Stored value.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones.
 * @returns {ReferencedItem | undefined} Referenced item, or `undefined` if not found.
 */
export const getReferencedItem = ({ fieldConfig, value, locale, pendingEntries = undefined }) => {
  const entries = withPendingEntries(
    getRefEntries(fieldConfig),
    fieldConfig.collection,
    pendingEntries,
  );

  // The option values are strings, while a value written by hand may be a number, e.g. `1`
  return getReferencedEntryLookup(entries, locale, fieldConfig).get(String(value));
};
