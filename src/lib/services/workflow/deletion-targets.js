import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import { getDeletionSelection } from '$lib/services/workflow';

/**
 * @import {
 * CascadeTarget,
 * InternalCollection,
 * InternalCollectionFile,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 */

/**
 * Get the entries whose references to the given entry are removed along with it, as well as those
 * referencing the rest of the selection it’s deleted with: see `getDeletionSelection()`. What a
 * removal may change is checked against these entries before the merge, and the same entries are
 * updated in the store after it. This has to be called while the deleted entry is still in the
 * store, as it’s what the references are matched against.
 * @param {UnpublishedEntry} entry Unpublished entry awaiting deletion.
 * @param {object} context Context.
 * @param {InternalCollection} context.collection Collection the entry belongs to.
 * @param {InternalCollectionFile | undefined} context.collectionFile Collection file, if the entry
 * belongs to a file or singleton collection.
 * @param {boolean} [context.components] Whether to remove the references made by editor components.
 * `false` reproduces the files earlier versions of the CMS wrote.
 * @returns {CascadeTarget[]} Referencing entries, with their references rewritten.
 */
export const getDeletionTargets = (entry, { collection, collectionFile, components }) =>
  planCascadeDelete({
    collection,
    collectionFile,
    entries: getDeletionSelection(entry),
    components,
  }).targets;
