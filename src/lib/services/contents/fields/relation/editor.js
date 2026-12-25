import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
import { getRelationTargetLabel } from '$lib/services/contents/fields/relation/helpers/field-options';
import { getRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';
import {
  getCreatableTargets,
  getRefEntriesWithPending,
  hasCreationRoom,
} from '$lib/services/contents/fields/relation/quick-add/offer';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * InternalEntryCollection,
 * RelationFieldTarget,
 * } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

/**
 * Look up the entries each target of a Relation field can refer to, pending ones included, and get
 * a function returning those of a target. They’re looked up right away, so a component can keep
 * them in a `$derived()` of their own while the options built from them change.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Draft being edited.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @returns {(target: RelationFieldTarget) => Entry[]} Function.
 */
export const createTargetEntryGetter = ({ draft, fieldConfig }) => {
  const entryMap = new Map(
    getRelationTargets(fieldConfig).map((target) => [
      target,
      getRefEntriesWithPending({ draft, fieldConfig: target }),
    ]),
  );

  return (target) => /** @type {Entry[]} */ (entryMap.get(target));
};

/**
 * Get the collections a new entry can be created in from a Relation field, to offer as buttons or
 * menu items.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {EntryDraft} args.draft Draft being edited.
 * @returns {{ collection: InternalEntryCollection, name: string, hasRoom: boolean }[]} Collections
 * with their singular labels and whether their entry quota has room for another entry.
 */
export const getCreateChoices = ({ fieldConfig, draft }) =>
  getCreatableTargets({ fieldConfig, draft }).map(({ collection }) => ({
    collection,
    name: getCollectionLabel(collection, { useSingular: true }),
    hasRoom: hasCreationRoom({ collection, draft }),
  }));

/**
 * Get the entries selected in a Relation field that can be edited, along with the collection each
 * one is in. With entries from more than one collection, each label is followed by that of its
 * collection, so two entries with the same label can be told apart.
 * @param {{ label: string, entry: Entry, target: RelationFieldTarget }[]} editableEntries Selected
 * entries that can be edited.
 * @returns {{ items: { label: string, entry: Entry, collectionName: string }[], name: string |
 * undefined }} Items to offer, and the singular label of their collection, unless there are none or
 * they come from more than one collection.
 */
export const getEditChoices = (editableEntries) => {
  const collectionNames = new Set(editableEntries.map(({ target }) => target.collection));
  const mixed = collectionNames.size > 1;
  const [collectionName] = collectionNames;
  const collection = mixed || !collectionName ? undefined : getCollection(collectionName);

  return {
    items: editableEntries.map(({ label, entry, target }) => ({
      label: mixed ? `${label} (${getRelationTargetLabel(target)})` : label,
      entry,
      collectionName: target.collection,
    })),
    name: collection ? getCollectionLabel(collection, { useSingular: true }) : undefined,
  };
};
