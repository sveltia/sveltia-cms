import { isReadonly } from '$lib/services/config/readonly';
import { getCollection } from '$lib/services/contents/collection';
import { countQuotaEntries } from '$lib/services/contents/collection/entries/count';
import {
  getNewPendingEntriesByCollection,
  getPendingEntriesByCollection,
} from '$lib/services/contents/draft/pending-entries';
import { getRefEntries } from '$lib/services/contents/fields/relation/helpers';
import { getRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';
import {
  canSaveAlongHost,
  getHostUnpublishedEntry,
  getQuickAddHost,
} from '$lib/services/contents/fields/relation/quick-add/host';
import { getCompanionEntries, getEditedCompanionEntries } from '$lib/services/workflow';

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
 * Get the new entries in the given collection that an earlier save of the host entry has committed
 * to its pull request, along with it. They aren’t in the collection until the pull request is
 * published.
 * @param {EntryDraft} draft Draft.
 * @param {string} collectionName Collection name.
 * @returns {Entry[]} Entries.
 */
const getHostCompanionEntries = (draft, collectionName) => {
  const hostEntry = getHostUnpublishedEntry(draft);

  return hostEntry ? getCompanionEntries(collectionName, [hostEntry]) : [];
};

/**
 * Get the collection a Relation field can have a new entry created in, so the entry can be
 * referenced right away. That’s the referenced collection, provided it holds entries that can be
 * created: a file/singleton collection has a fixed set of files, and a reference to one of them
 * points at a list item within the file, so there is nothing to create there. Nor can anything be
 * created in a hidden collection, whose entries aren’t meant to be edited, in a read-only
 * collection, or in one whose entries can’t be saved along with the host entry: see
 * {@link canSaveAlongHost}.
 * A field with the `collections` option can create entries in more than one collection, so this is
 * given one of its targets; see {@link getCreatableTargets}. It gives nothing for the field itself.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {EntryDraft} args.draft Draft being edited.
 * @returns {InternalEntryCollection | undefined} Collection, or `undefined` if entries can’t be
 * created for the field.
 * @see https://github.com/sveltia/sveltia-cms/issues/1112
 * @see https://github.com/sveltia/sveltia-cms/issues/1147
 */
export const getCreatableCollection = ({
  fieldConfig: { collection: collectionName, file: fileName },
  draft,
}) => {
  if (fileName) {
    return undefined;
  }

  const collection = collectionName ? getCollection(collectionName) : undefined;

  if (
    collection?._type !== 'entry' ||
    collection.hide ||
    collection.create === false ||
    isReadonly({ collection })
  ) {
    return undefined;
  }

  return canSaveAlongHost(getQuickAddHost(draft), collection) ? collection : undefined;
};

/**
 * Get the collections a Relation field can have a new entry created in, along with the target of
 * the field each one is created through, in the order of the targets. A field with the `collection`
 * option has at most one. A collection listed more than once is offered once, through its first
 * target. Whether there is room for another entry is up to {@link hasCreationRoom}.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {EntryDraft} args.draft Draft being edited.
 * @returns {{ target: RelationFieldTarget, collection: InternalEntryCollection }[]} Targets.
 */
export const getCreatableTargets = ({ fieldConfig, draft }) => {
  /** @type {Set<string>} */
  const seen = new Set();

  return getRelationTargets(fieldConfig).flatMap((target) => {
    const collection = getCreatableCollection({ fieldConfig: target, draft });

    if (!collection || seen.has(collection.name)) {
      return [];
    }

    seen.add(collection.name);

    return [{ target, collection }];
  });
};

/**
 * Check whether the collection’s entry quota leaves room for another entry, counting the entries
 * already added from the draft, which aren’t in the collection yet.
 * @param {object} args Arguments.
 * @param {InternalEntryCollection} args.collection Collection to create an entry in.
 * @param {EntryDraft} args.draft Draft being edited.
 * @returns {boolean} Whether an entry can be added.
 */
export const hasCreationRoom = ({ collection, draft }) => {
  const { name, limit = Infinity } = collection;
  // The entries only existing in a pull request take up a slot as well, while the collection’s
  // index file, its own page rather than one of the entries in it, doesn’t — see
  // `countQuotaEntries()`. That includes the new entries riding along in one, which a pending entry
  // becomes once the draft is saved, while the editor may stay open on the draft
  const companionIds = new Set(getCompanionEntries(name).map(({ id }) => id));

  const pendingCount = getNewPendingEntriesByCollection(draft, name).filter(
    ({ entry }) => !companionIds.has(entry.id),
  ).length;

  return countQuotaEntries(name) + pendingCount < limit;
};

/**
 * Get the pending entries of the draft that the given Relation field can refer to, in the shape of
 * the entries the field is offered otherwise, followed by the entries an earlier save of the host
 * entry has committed to its pull request.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Draft being edited.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {Entry[]} args.refEntries Entries the field refers to otherwise. A pending entry that is
 * among them is left out: once the draft is saved, the entries land in the collection a moment
 * before the draft goes away, and the field would offer each of them twice meanwhile.
 * @returns {Entry[]} Entries.
 */
export const getPendingRefEntries = ({ draft, fieldConfig, refEntries }) => {
  if (!draft) {
    return [];
  }

  const collectionName = /** @type {string} */ (fieldConfig.collection);
  // A pending entry becomes one riding along in the pull request once the draft is saved, while the
  // editor may stay open on the draft, so each entry is only offered once
  const seenIds = new Set(refEntries.map(({ id }) => id));

  return [
    ...getPendingEntriesByCollection(draft, collectionName).map(({ entry }) => entry),
    ...getHostCompanionEntries(draft, collectionName),
  ].filter(({ id }) => {
    if (seenIds.has(id)) {
      return false;
    }

    seenIds.add(id);

    return true;
  });
};

/**
 * Get the entries the given Relation field refers to, followed by the pending entries of the draft
 * it can refer to: the entries created from the field, or another one referring to the same
 * collection, are offered and shown along with the saved ones until they’re saved too. An entry
 * edited from such a field is offered as edited, in its own place, including one an earlier save
 * of the host entry has changed in its pull request.
 *
 * With the `collections` option, the entries are per target: pass each of the field’s targets in
 * turn.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Draft being edited.
 * @param {RelationField} args.fieldConfig Field configuration, or a target of one.
 * @returns {Entry[]} Entries.
 */
export const getRefEntriesWithPending = ({ draft, fieldConfig }) => {
  const savedEntries = getRefEntries(fieldConfig);
  const collectionName = /** @type {string} */ (fieldConfig.collection);
  const hostEntry = draft ? getHostUnpublishedEntry(draft) : undefined;

  // An entry edited from the field since is offered as edited, and one changed in the pull request
  // of the host entry by an earlier save as it stands there
  const editedEntries = new Map([
    ...(hostEntry ? getEditedCompanionEntries(collectionName, [hostEntry]) : []).map(
      (entry) => /** @type {[string, Entry]} */ ([entry.id, entry]),
    ),
    ...(draft ? getPendingEntriesByCollection(draft, collectionName) : [])
      .filter(({ baseEntry }) => !!baseEntry)
      .map(({ entry }) => /** @type {[string, Entry]} */ ([entry.id, entry])),
  ]);

  const refEntries = editedEntries.size
    ? savedEntries.map((entry) => editedEntries.get(entry.id) ?? entry)
    : savedEntries;

  const pendingEntries = getPendingRefEntries({ draft, fieldConfig, refEntries });

  return pendingEntries.length ? [...refEntries, ...pendingEntries] : refEntries;
};
