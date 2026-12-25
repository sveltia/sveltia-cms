import { isReadonly } from '$lib/services/config/readonly';
import { getCollection } from '$lib/services/contents/collection';
import { isDraftModified } from '$lib/services/contents/draft';
import { restoreBackup } from '$lib/services/contents/draft/backup/restore';
import { buildDraft } from '$lib/services/contents/draft/create';
import { runDefaultValueProviders } from '$lib/services/contents/draft/create/default-value-providers';
import {
  getPendingEntriesByCollection,
  isRelationFieldOf,
} from '$lib/services/contents/draft/pending-entries';
import { isEntryEditableAlong } from '$lib/services/contents/entry/editable';
import { getField } from '$lib/services/contents/entry/fields';
import { getListItemKeys } from '$lib/services/contents/entry/key-paths';
import { getEntryOptions } from '$lib/services/contents/fields/relation/helpers';
import { getValueReplacements } from '$lib/services/contents/fields/relation/helpers/ownership';
import {
  getRelationTargets,
  isMultiCollectionField,
} from '$lib/services/contents/fields/relation/helpers/targets';
import { getNestedPendingEntries } from '$lib/services/contents/fields/relation/quick-add/create';
import {
  canSaveAlongHost,
  compareWithLatest,
  getLatestEntry,
  getNestedQuickAddHost,
  getQuickAddHost,
  getUnlistedEntries,
} from '$lib/services/contents/fields/relation/quick-add/host';
import { getRefEntriesWithPending } from '$lib/services/contents/fields/relation/quick-add/offer';
import { getSnapshot } from '$lib/services/utils/state.svelte';
import {
  findEditingUnpublishedEntry,
  getUnpublishedEntry,
  getUnpublishedEntryByBranch,
  isPendingDeletion,
} from '$lib/services/workflow';
import { getUnpublishedEntryLabel } from '$lib/services/workflow/board';

/**
 * @import {
 * DraftValueStoreKey,
 * Entry,
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * PendingEntry,
 * RelationFieldTarget,
 * } from '$lib/types/private';
 * @import { FieldKeyPath, RelationField } from '$lib/types/public';
 */

/**
 * Work out what the quick-add dialog opens to edit the given entry: the pending entry it stands
 * for, if it has been added or edited from the parent draft already, and the version of an existing
 * entry the dialog’s draft is built from. That’s the latest version of the entry, so a change made
 * by someone else since the entry was edited is picked up, and reported, rather than undone without
 * notice. An entry deleted since is edited from the version it was edited from. See
 * {@link getLatestEntry}.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.parentDraft Draft being edited, holding the pending entries.
 * @param {Entry} [args.entry] Entry to edit, as the field offers it. `undefined` for a new entry.
 * @returns {{ pendingEntry?: PendingEntry, baseEntry?: Entry, changedSince: boolean }} Pending
 * entry, base entry, and whether the entry has been changed by someone else since it was edited.
 */
export const getEditTarget = ({ parentDraft, entry }) => {
  if (!entry) {
    return { changedSince: false };
  }

  const pendingEntry = parentDraft.pendingEntries.find(({ entry: { id } }) => id === entry.id);

  if (!pendingEntry) {
    return { baseEntry: entry, changedSince: false };
  }

  const { baseEntry } = pendingEntry;

  if (!baseEntry) {
    return { pendingEntry, changedSince: false };
  }

  const latestEntry = getLatestEntry(parentDraft, baseEntry.id);

  return {
    pendingEntry,
    baseEntry: latestEntry ?? baseEntry,
    changedSince: !!latestEntry && !!compareWithLatest(parentDraft, baseEntry),
  };
};

/**
 * Build the draft the quick-add dialog edits: a new entry, or the given entry. An entry pending on
 * the parent draft is opened with the values it was added with, on top of the latest version of the
 * entry if it’s an existing one, so the changes made by someone else since can be reviewed. See
 * {@link getEditTarget}.
 * @param {object} args Arguments.
 * @param {InternalEntryCollection} args.collection Collection of the entry.
 * @param {EntryDraft} args.parentDraft Draft the dialog is opened from.
 * @param {Entry} [args.entry] Entry to edit. `undefined` for a new entry.
 * @param {AbortSignal} [args.signal] Signal aborted once the draft is no longer needed, passed to
 * the default value providers.
 * @returns {Promise<{ draft: EntryDraft, changedSince: boolean }>} Draft, and whether the entry has
 * been changed by someone else since it was edited.
 */
export const buildQuickAddDraft = async ({
  collection,
  parentDraft,
  entry,
  signal = new AbortController().signal,
}) => {
  const parentPendingEntries = parentDraft.pendingEntries;
  const { pendingEntry, baseEntry, changedSince } = getEditTarget({ parentDraft, entry });

  const providerValues = baseEntry
    ? undefined
    : await runDefaultValueProviders({ collection, signal });

  // A new entry starts at the root of the collection folder. The default is the folder being
  // browsed, which belongs to the parent entry’s collection. The entry kept on the parent draft is
  // a `$state` proxy, which the draft can’t clone
  const draft = baseEntry
    ? buildDraft({ collection, originalEntry: getSnapshot(baseEntry) })
    : buildDraft({ collection, initialPath: '', providerValues });

  if (pendingEntry?.source) {
    // A new entry keeps its ID, so it takes the place of its earlier version when added again
    draft.id = pendingEntry.entry.id;
    // The values are copied, as the restore updates them in place
    await restoreBackup({ backup: getSnapshot(pendingEntry.source), draft });
  }

  // The entries pending on the parent draft are offered to the Relation fields of the entry as
  // well, and a nested quick-add takes them into account when it names and counts entries
  draft.pendingEntries = [...parentPendingEntries];
  // The entry is saved along with the entry being edited, which decides what can be added from the
  // Relation fields of the entry in turn
  draft.quickAddHost = getNestedQuickAddHost(parentDraft);

  return { draft, changedSince };
};

/**
 * Check whether the given draft of an existing entry, opened in the quick-add dialog, has been left
 * as it was, in which case there’s nothing to save along with the parent: adding it anyway would
 * rewrite the entry’s files for nothing. An entry edited before is still added again, as the user
 * may have undone the earlier changes, which then have to replace them. The entries the draft
 * inherited from the parent don’t count as a change, while those added from its own Relation
 * fields do.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft of the entry opened in the dialog.
 * @param {EntryDraft} args.parentDraft Draft being edited.
 * @returns {boolean} Result.
 */
export const isEditUnchanged = ({ draft, parentDraft }) =>
  !draft.isNew &&
  !parentDraft.pendingEntries.some(({ entry }) => entry.id === draft.id) &&
  !isDraftModified({ ...draft, pendingEntries: [] }) &&
  !getNestedPendingEntries({ draft, parentDraft }).length;

/**
 * Replace the values the entry being edited holds for an entry that has been changed with the
 * quick-add dialog, in every locale, if the change has changed the values the entry goes by, e.g.
 * the title of an entry referenced by its title, or the slug of a new entry that follows its title.
 * A field would otherwise be left pointing at an entry that no longer goes by the value. Not only
 * the Relation field the dialog was opened from is updated, but every Relation field of the entry
 * pointing at the same collection, e.g. `author` and `reviewers` both pointing at `authors`, each
 * with the values its own `value_field` gives. The values of a rich text editor component, whose
 * fields can’t be looked up, are only updated in the Relation field the dialog was opened from.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft being edited.
 * @param {FieldKeyPath} args.keyPath Key path of the Relation field.
 * @param {DraftValueStoreKey} args.valueStoreKey Key to store the values in {@link EntryDraft}.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {Entry} args.previousEntry Entry as it was before the change.
 * @param {Entry} args.entry Entry as it is now.
 */
export const replaceEntryValues = ({
  draft,
  keyPath,
  valueStoreKey,
  fieldConfig,
  previousEntry,
  entry,
}) => {
  const pendingEntries = getUnlistedEntries(draft);
  const { collectionName, fileName, isIndexFile } = draft;

  // With the `collections` option, the edited entry, which has been added to the pending ones by
  // now, tells which of the collections it’s in
  const refCollectionName = isMultiCollectionField(fieldConfig)
    ? draft.pendingEntries.find((pendingEntry) => pendingEntry.entry.id === entry.id)
        ?.collectionName
    : fieldConfig.collection;

  // Only the values of that collection change
  if (!refCollectionName) {
    return;
  }

  /**
   * Get the values to replace in the given locale for the given Relation field, keyed by the values
   * the entry went by.
   * @param {InternalLocaleCode} locale Locale.
   * @param {RelationField} config Field configuration.
   * @returns {Map<any, any>} Replacements, which are empty if the values haven’t changed, or can’t
   * be paired, as a list field used in the templates has gained or lost an item.
   */
  const getReplacements = (locale, config) =>
    getValueReplacements({
      fieldConfig: config,
      collectionName: refCollectionName,
      locale,
      previousEntry,
      entry,
      pendingEntries,
      /**
       * Get the entries a target can refer to.
       * @param {RelationFieldTarget} target Target.
       * @returns {Entry[]} Entries.
       */
      getTargetEntries: (target) => getRefEntriesWithPending({ draft, fieldConfig: target }),
    });

  /**
   * Replace the values held at the given key paths.
   * @param {FlattenedEntryContent} valueMap Values of a locale.
   * @param {FieldKeyPath[]} keyPaths Key paths.
   * @param {Map<any, any>} replacements Replacements.
   */
  const replaceValues = (valueMap, keyPaths, replacements) => {
    keyPaths.forEach((key) => {
      if (replacements.has(valueMap[key])) {
        valueMap[key] = replacements.get(valueMap[key]);
      }
    });
  };

  Object.entries(draft.currentValues).forEach(([locale, valueMap]) => {
    /**
     * Replacements for each Relation field found, as the fields of a list share the configuration.
     * @type {Map<RelationField, Map<any, any>>}
     */
    const replacementsByField = new Map();

    Object.keys(valueMap).forEach((key) => {
      const relationField = getField({
        collectionName,
        fileName,
        isIndexFile,
        valueMap,
        keyPath: key,
      });

      if (!isRelationFieldOf(relationField, refCollectionName)) {
        return;
      }

      if (!replacementsByField.has(relationField)) {
        replacementsByField.set(relationField, getReplacements(locale, relationField));
      }

      replaceValues(
        valueMap,
        [key],
        /** @type {Map<any, any>} */ (replacementsByField.get(relationField)),
      );
    });
  });

  if (valueStoreKey === 'extraValues') {
    Object.entries(draft.extraValues).forEach(([locale, valueMap]) => {
      const keyPaths = fieldConfig.multiple
        ? getListItemKeys(valueMap, keyPath, { live: true })
        : [keyPath];

      replaceValues(valueMap, keyPaths, getReplacements(locale, fieldConfig));
    });
  }
};

/**
 * Check whether the given entry, referenced by a Relation field, can be edited with the quick-add
 * dialog, and saved along with the entry being edited. An entry created from a Relation field can
 * be changed until it’s saved. An existing entry can be edited if it’s in an entry collection that
 * isn’t hidden, as a hidden one isn’t meant to be edited, and where it can be saved on its own,
 * provided it’s not the entry being edited itself, and can be saved along with the entry being
 * edited: see {@link canSaveAlongHost} and {@link isEntryEditableAlong}. Nor is an entry offered
 * that another pull request changes already: its own, or that of another entry it has been edited
 * along with. Nor one that has been changed on the configured branch since the pull request of the
 * entry being edited was opened, as its branch, which is never rebased, still has the entry as it
 * was then, or not at all: the edit would then be refused as an unexpected change on publishing, or
 * conflict with the newer version when merged.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Field configuration. With the `collections` option, the
 * target the entry belongs to.
 * @param {EntryDraft} args.draft Draft being edited.
 * @param {Entry} args.entry Referenced entry.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/1147
 */
export const canEditEntry = ({ fieldConfig, draft, entry }) => {
  const { file } = fieldConfig;
  const collectionName = /** @type {string} */ (fieldConfig.collection);

  const pendingEntry = getPendingEntriesByCollection(draft, collectionName).find(
    (_pendingEntry) => _pendingEntry.entry.id === entry.id,
  );

  // The dialog can only be opened again with the values of the draft, which an entry added before
  // they were kept doesn’t have
  if (pendingEntry && !pendingEntry.source) {
    return false;
  }

  if (pendingEntry && !pendingEntry.baseEntry) {
    return true;
  }

  const collection = getCollection(collectionName);

  if (
    file ||
    collection?._type !== 'entry' ||
    collection.hide ||
    isReadonly({ collection }) ||
    !isEntryEditableAlong(collection, entry) ||
    isPendingDeletion(entry)
  ) {
    return false;
  }

  const host = getQuickAddHost(draft);

  if (!canSaveAlongHost(host, collection)) {
    return false;
  }

  // Another pull request changes the entry already: its own, or that of another entry it has been
  // edited along with
  const editingEntry = findEditingUnpublishedEntry(entry);

  if (
    !!getUnpublishedEntry({ collectionName, subPath: entry.subPath }) ||
    (!!editingEntry && editingEntry.workflow.pullRequest.branch !== host.branch)
  ) {
    return false;
  }

  // An entry the pull request already changes, or holds as a new entry, is on its branch as it is
  if (!editingEntry && host.branch && entry.commitDate) {
    const { pullRequest, companions = [] } =
      getUnpublishedEntryByBranch(host.branch)?.workflow ?? {};

    if (
      pullRequest &&
      entry.commitDate > pullRequest.createdDate &&
      !companions.some((companion) => companion.entry.id === entry.id)
    ) {
      return false;
    }
  }

  return entry.id !== draft.id && !host.entryIds.includes(entry.id);
};

/**
 * Get the entries selected in the given Relation field that can be edited with the quick-add
 * dialog. A value matching more than one entry, e.g. a title two entries share, can’t tell which
 * entry it refers to, so it’s left out.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft being edited.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {(target: RelationFieldTarget) => Entry[]} args.getTargetEntries Function returning the
 * entries a target of the field can refer to, pending ones included.
 * @param {any} args.currentValue Field value: a single value, or a list of values if the field
 * allows multiple values.
 * @returns {{ value: any, label: string, entry: Entry, target: RelationFieldTarget }[]} Selected
 * entries with the value and the label they’re selected by, and the target the value belongs to:
 * the first one that has an entry going by it.
 */
export const getEditableEntries = ({
  draft,
  locale,
  fieldConfig,
  getTargetEntries,
  currentValue,
}) => {
  const values = (Array.isArray(currentValue) ? currentValue : [currentValue]).filter(
    (value) => value !== undefined && value !== null && value !== '',
  );

  if (!values.length) {
    return [];
  }

  const pendingEntries = getUnlistedEntries(draft);
  const valueSet = new Set(values);

  // Only the options going by a selected value are kept, grouped by the value
  const optionsByTarget = getRelationTargets(fieldConfig).map((target) =>
    Map.groupBy(
      getTargetEntries(target).flatMap((entry) =>
        getEntryOptions({ locale, fieldConfig: target, refEntry: entry, pendingEntries })
          .filter(({ value }) => valueSet.has(value))
          .map(({ label, value }) => ({ value, label, entry, target })),
      ),
      ({ value }) => value,
    ),
  );

  // Two values can go by the same entry, e.g. two items of a list field used as the value, which is
  // then offered once
  const seenIds = new Set();

  return values.flatMap((value) => {
    const [match, ...others] =
      optionsByTarget.find((optionsByValue) => optionsByValue.has(value))?.get(value) ?? [];

    if (
      !match ||
      others.some(({ entry }) => entry.id !== match.entry.id) ||
      seenIds.has(match.entry.id) ||
      !canEditEntry({ fieldConfig: match.target, draft, entry: match.entry })
    ) {
      return [];
    }

    seenIds.add(match.entry.id);

    return [match];
  });
};

/**
 * Get the name of the entry whose pull request changes the entry of the given draft along with it,
 * the entry having been edited from a Relation field of that entry. Saving the draft on its own
 * then changes the entry in two places, which Git combines or refuses to combine when the pull
 * request is published.
 * @param {EntryDraft | null | undefined} draft Draft being edited.
 * @returns {string | undefined} Name of the entry, e.g. its title, or `undefined` if no other pull
 * request changes the entry.
 */
export const getEditingHostName = (draft) => {
  if (!draft || draft.isNew || !draft.originalEntry) {
    return undefined;
  }

  const hostEntry = findEditingUnpublishedEntry(draft.originalEntry);

  return hostEntry ? getUnpublishedEntryLabel(hostEntry) : undefined;
};
