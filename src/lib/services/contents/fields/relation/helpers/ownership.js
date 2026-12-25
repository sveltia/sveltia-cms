/**
 * Which entry a stored value of a Relation field belongs to, when the field has the `collections`
 * option and entries of different collections go by the same value: the value belongs to the first
 * target that has an entry going by it. A change to one entry must only touch the values it owns.
 */

import { getEntryOptions, getRefEntries } from '$lib/services/contents/fields/relation/helpers';
import { getReferencedEntryLookup } from '$lib/services/contents/fields/relation/helpers/lookup';
import {
  findRelationTargets,
  getRelationTargets,
  isMultiCollectionField,
} from '$lib/services/contents/fields/relation/helpers/targets';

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
 * @typedef {object} OwnershipArgs
 * @property {RelationField} fieldConfig Field configuration.
 * @property {string} [collectionName] Collection of the entry. Only needed for a field with the
 * `collections` option.
 * @property {string} [fileName] File of the entry, for a file/singleton collection.
 * @property {InternalLocaleCode} locale Locale of the entry holding the field.
 * @property {(target: RelationFieldTarget) => Entry[]} [getTargetEntries] Function returning the
 * entries a target can refer to, as they were before the change. Default: the saved ones.
 * @property {UnlistedEntry[]} [pendingEntries] Entries not yet among the saved ones.
 */

/**
 * Get the targets of the field the given entry can be referred to by. A field with the `collection`
 * option has one, whatever the entry.
 * @param {Pick<OwnershipArgs, 'fieldConfig' | 'collectionName' | 'fileName'>} args Arguments.
 * @returns {{ target: RelationFieldTarget, index: number }[]} Targets with their position.
 */
const getEntryTargets = ({ fieldConfig, collectionName = '', fileName }) =>
  isMultiCollectionField(fieldConfig)
    ? findRelationTargets({ fieldConfig, collectionName, fileName })
    : [{ target: getRelationTargets(fieldConfig)[0], index: 0 }];

/**
 * Get the values an entry goes by under the given target.
 * @param {object} args Arguments.
 * @param {RelationFieldTarget} args.target Target.
 * @param {Entry} args.entry Entry.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones.
 * @returns {any[]} Values.
 */
const getValues = ({ target, entry, locale, pendingEntries }) =>
  getEntryOptions({ locale, fieldConfig: target, refEntry: entry, pendingEntries }).map(
    ({ value }) => value,
  );

/**
 * Get every value an entry goes by in the field, including one belonging to another entry of an
 * earlier target. See {@link getOwnedValues} for those that stand for the entry.
 * @param {Omit<OwnershipArgs, 'getTargetEntries'> & { entry: Entry }} args Arguments.
 * @returns {any[]} Values.
 */
export const getEntryValues = ({ entry, locale, pendingEntries, ...args }) =>
  getEntryTargets(args).flatMap(({ target }) =>
    getValues({ target, entry, locale, pendingEntries }),
  );

/**
 * Get a function that tells whether a value belongs to a target listed before the given one,
 * leaving out the entries being changed.
 * @param {object} args Arguments. See {@link OwnershipArgs} for those not described here.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {number} args.index Position of the target.
 * @param {Set<string>} args.excludeIds IDs of the entries being changed.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {OwnershipArgs['getTargetEntries']} [args.getTargetEntries] Function returning entries.
 * @returns {(value: any) => boolean} Function. It’s always `false` for the first target, which is
 * the only one of a field with the `collection` option.
 */
const getClaimChecker = ({ fieldConfig, index, excludeIds, locale, getTargetEntries }) => {
  const earlierTargets = getRelationTargets(fieldConfig)
    .slice(0, index)
    .map((target) => ({ target, entries: (getTargetEntries ?? getRefEntries)(target) }));

  return (value) => {
    const key = String(value);

    return earlierTargets.some(({ target, entries }) => {
      // The lookup table is cached, while building the options of every entry is slow
      const owner = getReferencedEntryLookup(entries, locale, target).get(key)?.refEntry;

      if (!owner || !excludeIds.has(owner.id)) {
        return !!owner;
      }

      // The table only has the first entry going by the value, so look for another one
      return entries.some(
        (entry) =>
          !excludeIds.has(entry.id) &&
          getValues({ target, entry, locale }).some((_value) => String(_value) === key),
      );
    });
  };
};

/**
 * Get the values that stand for the given entries in the field: those they go by, other than the
 * ones belonging to another entry of an earlier target. When the entries of several targets are
 * changed at once, a value they share is included.
 * @param {OwnershipArgs & { entries: Entry[], excludeIds?: Set<string> }} args Arguments.
 * `excludeIds` are the entries being changed, by default the given ones.
 * @returns {any[]} Values.
 */
export const getOwnedValues = ({
  entries,
  excludeIds = new Set(entries.map(({ id }) => id)),
  ...args
}) =>
  getEntryTargets(args).flatMap(({ target, index }) => {
    const isClaimed = getClaimChecker({ ...args, index, excludeIds });
    const { locale, pendingEntries } = args;

    return entries
      .flatMap((entry) => getValues({ target, entry, locale, pendingEntries }))
      .filter((value) => !isClaimed(value));
  });

/**
 * Work out how the values standing for an entry change along with it.
 * @param {OwnershipArgs & { previousEntry: Entry, entry: Entry }} args Arguments.
 * @returns {Map<any, any>} Map of old value to new value, holding only the values that change and
 * that the entry owned before the change. Empty if the old and new values can’t be paired, as a
 * list field used in the templates has gained or lost an item.
 */
export const getValueReplacements = ({ previousEntry, entry, ...args }) => {
  /** @type {Map<any, any>} */
  const replacements = new Map();
  /** @type {Set<any>} */
  const settled = new Set();

  getEntryTargets(args).forEach(({ target, index }) => {
    const { locale, pendingEntries } = args;
    const oldValues = getValues({ target, entry: previousEntry, locale, pendingEntries });
    const newValues = getValues({ target, entry, locale, pendingEntries });

    // Both lists are produced from the same content, so a mismatch means the templates couldn’t be
    // resolved consistently. Rewriting references on a guess would corrupt them
    if (oldValues.length === newValues.length) {
      const isClaimed = getClaimChecker({
        ...args,
        index,
        excludeIds: new Set([previousEntry.id]),
      });

      oldValues.forEach((oldValue, i) => {
        if (oldValue !== newValues[i] && !settled.has(oldValue) && !isClaimed(oldValue)) {
          replacements.set(oldValue, newValues[i]);
        }
      });
    }

    // An earlier target decides what becomes of a value, even by leaving it as it is
    oldValues.forEach((value) => settled.add(value));
  });

  return replacements;
};
