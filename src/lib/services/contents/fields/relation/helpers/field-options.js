/**
 * The options of a Relation field, whichever of the `collection` and `collections` options it has.
 * Those of a single collection, which these are built from, are in the parent module.
 */

import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { getListItemKeys } from '$lib/services/contents/entry/key-paths';
import {
  getEntryOptions,
  getOptions,
  MAX_OPTION_CACHE_SIZE,
  withPendingEntries,
} from '$lib/services/contents/fields/relation/helpers';
import {
  getObjectId,
  getOptionLabelMap,
} from '$lib/services/contents/fields/relation/helpers/cache';
import { buildEntryLookup } from '$lib/services/contents/fields/relation/helpers/entry-lookup';
import {
  getRelationTargets,
  isMultiCollectionField,
} from '$lib/services/contents/fields/relation/helpers/targets';
import { getOrCreateBounded } from '$lib/services/utils/cache';

/**
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * RelationFieldTarget,
 * RelationOption,
 * UnlistedEntry,
 * } from '$lib/types/private';
 * @import { FieldKeyPath, RelationField } from '$lib/types/public';
 * @import { SharedValues } from '$lib/services/contents/i18n/shared-values';
 */

/**
 * Cache of the combined options of fields with the `collections` option.
 * @type {Map<string, RelationOption[]>}
 */
export const combinedOptionCacheMap = new Map();

/**
 * Cache keys of the combined option sets being built, without the entry lists, so a label template
 * referring back to the field being built doesn’t recurse.
 * @type {Set<string>}
 */
const combinedOptionsInProgress = new Set();

/**
 * Get the label of the group of options a target of a field with the `collections` option has: the
 * label of its file, or that of its collection.
 * @param {RelationFieldTarget} target Target.
 * @returns {string} Label.
 */
export const getRelationTargetLabel = ({ collection: collectionName, file: fileName }) => {
  const collection = getCollection(collectionName);

  if (!collection) {
    return collectionName;
  }

  if (fileName) {
    return getCollectionFile(collection, fileName)?.label || fileName;
  }

  return getCollectionLabel(collection);
};

/**
 * Get the entries a target can refer to by default: those of the referenced collection, along with
 * the pending ones. The same array is returned while the entries stay the same, which the option
 * cache relies on, and the entry of a referenced file is picked out while the options are built.
 * @param {RelationFieldTarget} target Target.
 * @param {UnlistedEntry[]} [pendingEntries] Entries not yet among the saved ones.
 * @returns {Entry[]} Entries.
 */
const getDefaultTargetEntries = ({ collection: collectionName }, pendingEntries) =>
  withPendingEntries(getEntriesByCollection(collectionName), collectionName, pendingEntries);

/**
 * Leave out the options of each target that an earlier target has already offered the same value
 * of, or has another entry going by, and label the rest with their group.
 * @param {object} args Arguments.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {RelationFieldTarget[]} args.targets Targets.
 * @param {Entry[][]} args.entryLists Entries each target can refer to.
 * @param {RelationOption[][]} args.optionSets Options of each target.
 * @param {string[]} args.labels Group label of each target.
 * @returns {RelationOption[]} Options.
 */
const combineOptions = ({ locale, targets, entryLists, optionSets, labels }) => {
  /** @type {Set<string>} */
  const offered = new Set();

  /**
   * Get the entry a target has going by the given value, whether or not the value is among its
   * options, which its filters can leave it out of.
   * @param {number} index Target index.
   * @param {string} value Value.
   * @returns {Entry | undefined} Entry.
   */
  const findEntry = (index, value) =>
    buildEntryLookup({
      entries: entryLists[index],
      locale,
      fieldConfig: targets[index],
      getEntryOptions,
    }).get(value)?.refEntry;

  return targets.flatMap((_target, index) => {
    const options = optionSets[index].filter(({ value }) => {
      const key = String(value);

      if (offered.has(key)) {
        return false;
      }

      // The value belongs to the first target that has an entry going by it, so the option of a
      // later target would be resolved to that entry. The same collection can be listed twice, in
      // which case both targets have the very same entry
      const ownerIndex = targets.findIndex((_, i) => i < index && !!findEntry(i, key));

      return ownerIndex === -1 || findEntry(ownerIndex, key)?.id === findEntry(index, key)?.id;
    });

    options.forEach(({ value }) => offered.add(String(value)));

    return options.map((option) => ({ ...option, group: labels[index] }));
  });
};

/**
 * Get the options of a Relation field, whichever way its collections are given. With the
 * `collections` option, the options of each target are listed in the order of the targets, each
 * target’s own sorted as in {@link getOptions} and labelled with its `group`. When two targets give
 * the same value, the option of the earlier one is kept.
 * @param {object} args Arguments. See {@link getOptions} for those not described here.
 * @param {InternalLocaleCode} args.locale Current locale.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {(target: RelationFieldTarget) => Entry[]} [args.getTargetEntries] Function returning the
 * entries a target can refer to, instead of the saved and pending ones of its collection.
 * @param {FlattenedEntryContent} [args.currentLocaleValues] See {@link getOptions}.
 * @param {string} [args.currentSlug] See {@link getOptions}.
 * @param {UnlistedEntry[]} [args.pendingEntries] See {@link getOptions}.
 * @param {SharedValues} [args.sharedValues] See {@link getOptions}.
 * @param {(keyPath: string) => boolean} [args.isFieldHidden] See {@link getOptions}.
 * @param {boolean} [args.forDisplay] See {@link getOptions}.
 * @returns {RelationOption[]} Options. The same array is returned while nothing changes, for a
 * field with the `collections` option as for any other.
 */
export const getFieldOptions = ({
  locale,
  fieldConfig,
  pendingEntries = undefined,
  getTargetEntries = (target) => getDefaultTargetEntries(target, pendingEntries),
  forDisplay = true,
  ...args
}) => {
  /**
   * Get the options of one target.
   * @param {RelationFieldTarget} target Target.
   * @param {Entry[]} refEntries Entries.
   * @returns {RelationOption[]} Options.
   */
  const getTargetOptions = (target, refEntries) =>
    getOptions({ ...args, locale, fieldConfig: target, refEntries, pendingEntries, forDisplay });

  const targets = getRelationTargets(fieldConfig);

  if (!isMultiCollectionField(fieldConfig)) {
    return getTargetOptions(targets[0], getTargetEntries(targets[0]));
  }

  const progressKey = `${locale}|${getObjectId(fieldConfig)}|${forDisplay}`;

  if (combinedOptionsInProgress.has(progressKey)) {
    return [];
  }

  combinedOptionsInProgress.add(progressKey);

  try {
    const entryLists = targets.map(getTargetEntries);
    const optionSets = targets.map((target, i) => getTargetOptions(target, entryLists[i]));
    const labels = targets.map(getRelationTargetLabel);
    const ids = [...entryLists, ...optionSets].map(getObjectId).join(',');
    const cacheKey = `${progressKey}|${ids}|${JSON.stringify(labels)}`;

    return getOrCreateBounded(
      combinedOptionCacheMap,
      cacheKey,
      () => combineOptions({ locale, targets, entryLists, optionSets, labels }),
      MAX_OPTION_CACHE_SIZE,
    );
  } finally {
    combinedOptionsInProgress.delete(progressKey);
  }
};

/**
 * Resolve the display value(s) for a relation field.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {FlattenedEntryContent} args.valueMap Object holding current entry values.
 * @param {FieldKeyPath} args.keyPath Field key path, e.g. `author.name`.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones, which the
 * value can refer to.
 * @param {boolean} [args.forDisplay] Whether the labels are to be displayed rather than stored. See
 * `getFieldDisplayValue()`.
 * @returns {any | any[]} Resolved field value(s).
 */
export const getReferencedOptionLabel = ({
  fieldConfig,
  valueMap,
  keyPath,
  locale,
  pendingEntries = undefined,
  forDisplay = true,
}) => {
  const { multiple } = fieldConfig;
  const refOptions = getFieldOptions({ locale, fieldConfig, pendingEntries, forDisplay });
  const optionLabelMap = getOptionLabelMap(refOptions);

  /**
   * Get the label by value. The option values are strings, while a stored value can be a number
   * read from a file, e.g. `author: 3`, so it’s looked up as a string, like the preview does.
   * @param {any} _value Stored value.
   * @returns {string} Label.
   */
  const getLabel = (_value) =>
    (_value !== null && _value !== undefined && optionLabelMap.get(String(_value))) || _value;

  if (multiple) {
    return getListItemKeys(valueMap, keyPath).map((key) => getLabel(valueMap[key]));
  }

  return getLabel(valueMap[keyPath]);
};
