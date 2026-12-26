import {
  getEntryOptions,
  getRefEntries,
  withPendingEntries,
} from '$lib/services/contents/fields/relation/helpers';
import { buildEntryLookup } from '$lib/services/contents/fields/relation/helpers/entry-lookup';
import { getRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';

/**
 * @import {
 * Entry,
 * InternalLocaleCode,
 * RelationFieldTarget,
 * UnlistedEntry,
 * } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

/**
 * @typedef {import('$lib/services/contents/fields/relation/helpers/entry-lookup').ReferencedItem &
 * { target: RelationFieldTarget }} OwnedReferencedItem
 */

/**
 * Get a lookup table of the given referenced entries by the value a Relation field stores. The
 * values are resolved with the field’s `value_field` template the same way as the field’s options,
 * so a template like `{{locale}}/{{slug}}` or `{{fields.name.first}}` matches the stored values.
 * The table is built once per entry list, field and locale.
 * @param {Entry[]} entries Referenced entries.
 * @param {InternalLocaleCode} locale Locale code.
 * @param {RelationField} fieldConfig Relation field config, or a target of one.
 * @returns {ReturnType<typeof buildEntryLookup>} Items by value.
 */
export const getReferencedEntryLookup = (entries, locale, fieldConfig) =>
  buildEntryLookup({ entries, locale, fieldConfig, getEntryOptions });

/**
 * Find what a Relation field value refers to. With the `collections` option, the value belongs to
 * the first target that has an entry going by it.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Relation field config.
 * @param {any} args.value Stored value.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones.
 * @param {(target: RelationFieldTarget) => Entry[]} [args.getTargetEntries] Function returning the
 * entries a target can refer to, instead of the saved and pending ones.
 * @returns {OwnedReferencedItem | undefined} Referenced item along with the target owning the
 * value, or `undefined` if not found.
 */
export const getReferencedItem = ({
  fieldConfig,
  value,
  locale,
  pendingEntries = undefined,
  getTargetEntries = (target) =>
    withPendingEntries(getRefEntries(target), target.collection, pendingEntries),
}) => {
  // The option values are strings, while a value written by hand may be a number, e.g. `1`
  const key = String(value);

  // eslint-disable-next-line no-restricted-syntax
  for (const target of getRelationTargets(fieldConfig)) {
    const item = getReferencedEntryLookup(getTargetEntries(target), locale, target).get(key);

    if (item) {
      return { ...item, target };
    }
  }

  return undefined;
};
