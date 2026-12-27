import { getVisibleValues, isDraftFieldHidden } from '$lib/services/contents/draft/conditions';
import { getFileDrafts } from '$lib/services/contents/draft/file-drafts';
import { getField } from '$lib/services/contents/entry/fields';
import { findRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * PendingEntry,
 * } from '$lib/types/private';
 * @import { Field, RelationField } from '$lib/types/public';
 */

/**
 * Check whether the given field is a Relation field referring to the given collection’s entries.
 * @param {Field | undefined} field Field configuration.
 * @param {string} collectionName Collection name.
 * @returns {field is RelationField} Result.
 */
export const isRelationFieldOf = (field, collectionName) =>
  field?.widget === 'relation' &&
  findRelationTargets({ fieldConfig: /** @type {RelationField} */ (field), collectionName })
    .length > 0;

/**
 * A set of values a pending entry can be referenced from.
 * @typedef {object} ValueSource
 * @property {FlattenedEntryContent} valueMap Flattened values.
 * @property {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} [fieldArgs] Arguments to look up the field
 * holding a value, so only a Relation field pointing at the entry’s collection counts. Omitted for
 * the values of rich text editor components, whose fields can’t be looked up by key path; any
 * matching value counts there.
 */

/**
 * Get the pending entries of the given draft that belong to the given collection.
 * @param {EntryDraft} draft Draft being edited.
 * @param {string} collectionName Collection name.
 * @returns {PendingEntry[]} Pending entries.
 */
export const getPendingEntriesByCollection = (draft, collectionName) =>
  draft.pendingEntries.filter((pendingEntry) => pendingEntry.collectionName === collectionName);

/**
 * Get the pending entries of the given draft that are new to the given collection, leaving out the
 * existing entries edited from a Relation field, which already take up a slot, a slug and a number.
 * @param {EntryDraft} draft Draft being edited.
 * @param {string} collectionName Collection name.
 * @returns {PendingEntry[]} Pending entries.
 */
export const getNewPendingEntriesByCollection = (draft, collectionName) =>
  getPendingEntriesByCollection(draft, collectionName).filter(({ baseEntry }) => !baseEntry);

/**
 * Get the values the entry being edited holds: the field values in every locale, and the values of
 * the rich text editor components, which are stored apart. Those of fields hidden by their
 * `condition` option are left out, as they aren’t saved.
 * @param {EntryDraft} draft Draft.
 * @returns {ValueSource[]} Value sources.
 */
const getDraftValueSources = (draft) => {
  const { collectionName, fileName, isIndexFile, currentValues, extraValues } = draft;

  return [
    ...Object.entries(currentValues).map(([locale, valueMap]) => ({
      valueMap: getVisibleValues(draft, locale, valueMap),
      fieldArgs: { collectionName, fileName, isIndexFile },
    })),
    ...Object.entries(extraValues).map(([locale, valueMap]) => ({
      valueMap: Object.fromEntries(
        Object.entries(valueMap).filter(
          ([keyPath]) => !isDraftFieldHidden({ draft, locale, keyPath }),
        ),
      ),
    })),
  ];
};

/**
 * Get the values a pending entry holds in every locale, which is what a pending entry created from
 * a field of that entry is referenced by.
 * @param {PendingEntry} pendingEntry Pending entry.
 * @returns {ValueSource[]} Value sources.
 */
const getPendingEntryValueSources = ({ collectionName, entry }) =>
  Object.values(entry.locales).flatMap(({ content }) =>
    content ? [{ valueMap: content, fieldArgs: { collectionName } }] : [],
  );

/**
 * Check whether any of the given sources holds one of the values the pending entry goes by, in a
 * field that can refer to it. Two collections can have an entry going by the same value, e.g. a tag
 * and a category both stored by the slug `news`, so a value alone doesn’t tell which entry a field
 * refers to.
 * @param {ValueSource[]} sources Value sources to look in.
 * @param {PendingEntry} pendingEntry Pending entry.
 * @returns {boolean} Whether the entry is referenced.
 */
const isReferencedIn = (sources, { collectionName, values }) =>
  sources.some(({ valueMap, fieldArgs }) =>
    Object.entries(valueMap).some(([keyPath, value]) => {
      if (!values.includes(value)) {
        return false;
      }

      if (!fieldArgs) {
        return true;
      }

      const field = getField({ ...fieldArgs, valueMap, keyPath });

      // A value in a field that can’t be looked up is given the benefit of the doubt
      return !field || isRelationFieldOf(field, collectionName);
    }),
  );

/**
 * Get the pending entries of the given draft that are still referenced, as they are on the draft.
 * See {@link getReferencedPendingEntries}, which detaches them for saving.
 * @param {EntryDraft} draft Draft.
 * @returns {Set<PendingEntry>} Referenced pending entries.
 */
export const getReferencedPendingEntrySet = (draft) => {
  const sources = getDraftValueSources(draft);
  /** @type {Set<PendingEntry>} */
  const referenced = new Set();

  /**
   * Add the pending entries referenced by the sources collected so far.
   * @returns {boolean} Whether any entry has been added.
   */
  const grow = () => {
    const newlyReferenced = draft.pendingEntries.filter(
      (pendingEntry) => !referenced.has(pendingEntry) && isReferencedIn(sources, pendingEntry),
    );

    newlyReferenced.forEach((pendingEntry) => {
      referenced.add(pendingEntry);
      sources.push(...getPendingEntryValueSources(pendingEntry));
    });

    return newlyReferenced.length > 0;
  };

  while (grow()) {
    // Keep going until no more entries are reached
  }

  return referenced;
};

/**
 * Get the pending entries referred to by any of the files of an entry.
 * @param {EntryDraft} draft Main draft.
 * @returns {Set<PendingEntry>} Referenced pending entries, as they are on the drafts.
 */
export const getReferencedPendingEntrySetOfFiles = (draft) =>
  new Set(
    getFileDrafts(draft).flatMap(({ draft: fileDraft }) => [
      ...getReferencedPendingEntrySet(fileDraft),
    ]),
  );

/**
 * Get the existing entries edited from a Relation field that the given draft still refers to, as
 * they are on the draft. The cheap check comes first, as this runs on every change: nothing is
 * looked up unless the draft has such an entry at all.
 * @param {EntryDraft} draft Draft.
 * @returns {PendingEntry[]} Edited pending entries.
 */
export const getReferencedEditedEntries = (draft) =>
  draft.pendingEntries?.some(({ baseEntry }) => !!baseEntry)
    ? [...getReferencedPendingEntrySet(draft)].filter(({ baseEntry }) => !!baseEntry)
    : [];

/**
 * Get the pending entries of the given draft that are still referenced, so they can be saved along
 * with the entry. An entry was created from a Relation field and selected there right away, so it’s
 * only wanted as long as one of the values it goes by is still held by a field in one of the
 * locales, including a field of a rich text editor component. A deselected entry is left out of
 * the save rather than created for nothing. A pending entry can also be referenced by another
 * pending entry rather than by the entry being edited, when it was created from a Relation field of
 * that entry’s quick-add dialog, so the referenced set is grown until no more entries are reached,
 * and one referenced only by a deselected entry is left out along with it.
 * @param {EntryDraft} draft Draft to save.
 * @returns {PendingEntry[]} Pending entries, in the order they were added, detached from the
 * reactive draft: they go into the entry and asset stores, whose consumers may clone them, which a
 * `$state` proxy can’t be.
 */
export const getReferencedPendingEntries = (draft) => {
  const referenced = getReferencedPendingEntrySet(draft);

  return draft.pendingEntries
    .filter((pendingEntry) => referenced.has(pendingEntry))
    .map((pendingEntry) => getSnapshot(pendingEntry));
};
