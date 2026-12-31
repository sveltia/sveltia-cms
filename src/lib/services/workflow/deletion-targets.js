import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import { getDeletionSelection } from '$lib/services/workflow';

/**
 * @import {
 * CascadeDeletePlan,
 * Entry,
 * InternalCollection,
 * InternalCollectionFile,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 */

/**
 * Work out what deleting the given entry, along with the rest of the selection it’s deleted with
 * (see `getDeletionSelection()`), means for the entries referring to them. This has to be called
 * while the deleted entry is still in the store, as it’s what the references are matched against.
 * @param {UnpublishedEntry} entry Unpublished entry awaiting deletion.
 * @param {object} context Context.
 * @param {InternalCollection} context.collection Collection the entry belongs to.
 * @param {InternalCollectionFile | undefined} context.collectionFile Collection file, if the entry
 * belongs to a file or singleton collection.
 * @param {boolean} [context.components] Whether to remove the references made by editor components.
 * `false` reproduces the files earlier versions of the CMS wrote.
 * @param {(collectionName: string) => Entry[]} [context.getEntries] See `planCascadeDelete()`.
 * @returns {CascadeDeletePlan} Plan.
 */
export const getDeletionPlan = (entry, { collection, collectionFile, components, getEntries }) =>
  planCascadeDelete({
    collection,
    collectionFile,
    entries: getDeletionSelection(entry),
    components,
    getEntries,
  });

/**
 * Get the entries whose references to the given entry are removed along with it, as well as those
 * referencing the rest of the selection it’s deleted with. What a removal may change is checked
 * against these entries before the merge, and the same entries are updated in the store after it.
 * @param {UnpublishedEntry} entry Unpublished entry awaiting deletion.
 * @param {Parameters<typeof getDeletionPlan>[1]} context Context.
 * @returns {CascadeDeletePlan['targets']} Referencing entries, with their references rewritten.
 */
export const getDeletionTargets = (entry, context) => getDeletionPlan(entry, context).targets;
