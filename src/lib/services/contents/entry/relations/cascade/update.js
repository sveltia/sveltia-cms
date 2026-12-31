import { _ } from '@sveltia/i18n';

import { isConfigReadonly } from '$lib/services/config/readonly';
import { getExistingCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { buildTargetChanges } from '$lib/services/contents/entry/cascade';
import { getReadonlyEntryLabel, isEntryReadonly } from '$lib/services/contents/entry/readonly';
import {
  getReferencingRelationFields,
  getRelationKeyPaths,
} from '$lib/services/contents/entry/relations';
import { collectCascadeTargets } from '$lib/services/contents/entry/relations/cascade';
import {
  collectComponentCascadeTargets,
  getComponentReferenceFields,
} from '$lib/services/contents/entry/relations/cascade/components';
import { getValueReplacements } from '$lib/services/contents/fields/relation/helpers/ownership';

/**
 * @import { IndexedDB } from '@sveltia/utils/storage';
 * @import {
 * CascadeTarget,
 * Entry,
 * FileChange,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalLocaleCode,
 * ResolvedRelationField,
 * ResolvedRichTextField,
 * SavingEntryUpdater,
 * } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 * @import { CascadeContentUpdater } from '$lib/services/contents/entry/relations/cascade';
 * @import {
 * ComponentResultHandler,
 * } from '$lib/services/contents/entry/relations/cascade/components';
 */

/**
 * Build a copy of the entry as it will exist once the save completes, but with everything except
 * its identity left untouched. Relation values are derived from templates that may combine the
 * entry slug with content fields, so recomputing them against the original content isolates the
 * effect of the rename: the two value lists are then guaranteed to line up one to one, whereas
 * content edits made in the same save could add or remove values and make them impossible to pair.
 * @param {object} args Arguments.
 * @param {Entry} args.originalEntry Entry as it was before the save.
 * @param {Entry} args.savingEntry Entry being saved.
 * @param {string} [args.canonicalSlugKey] Property name of the canonical slug, which mirrors the
 * default locale’s slug and therefore changes along with it.
 * @returns {Entry} Renamed entry.
 */
export const createRenamedEntry = ({ originalEntry, savingEntry, canonicalSlugKey }) => ({
  ...originalEntry,
  slug: savingEntry.slug,
  locales: Object.fromEntries(
    Object.entries(originalEntry.locales).map(([locale, localizedEntry]) => {
      const { slug, content } = savingEntry.locales[locale] ?? {};
      const canonicalSlug = canonicalSlugKey ? content?.[canonicalSlugKey] : undefined;

      return [
        locale,
        {
          ...localizedEntry,
          slug: slug ?? localizedEntry.slug,
          content:
            canonicalSlugKey && canonicalSlug !== undefined && localizedEntry.content
              ? { ...localizedEntry.content, [canonicalSlugKey]: canonicalSlug }
              : localizedEntry.content,
        },
      ];
    }),
  ),
});

/**
 * Work out how the values identifying the renamed entry in a Relation field change, for entries
 * holding the field in the given locale.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Relation field config.
 * @param {string} [args.collectionName] Collection of the renamed entry. Required for a field with
 * the `collections` option.
 * @param {string} [args.fileName] File of the renamed entry, for a file/singleton collection.
 * @param {Entry} args.originalEntry Entry as it was before the save.
 * @param {Entry} args.renamedEntry Entry from {@link createRenamedEntry}.
 * @param {InternalLocaleCode} args.locale Locale of the entries holding the field.
 * @returns {Map<any, any>} Map of old value to new value, holding only the values that change.
 */
export const getReplacementMap = ({ originalEntry, renamedEntry, ...args }) =>
  getValueReplacements({ ...args, previousEntry: originalEntry, entry: renamedEntry });

/**
 * Replace the outdated references in a copy of the given content map.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Flattened entry content. Not modified.
 * @param {ResolvedRelationField} args.relation Relation field to update.
 * @param {Map<any, any>} args.replacements Map of old value to new value.
 * @returns {FlattenedEntryContent | undefined} Updated content, or `undefined` if the content holds
 * no outdated reference.
 */
export const replaceReferences = ({ content, relation, replacements }) => {
  const { keyPath, valuePattern, multiple } = relation;

  const outdatedKeyPaths = getRelationKeyPaths({ content, keyPath, valuePattern, multiple }).filter(
    (key) => replacements.has(content[key]),
  );

  if (!outdatedKeyPaths.length) {
    return undefined;
  }

  const updatedContent = { ...content };

  outdatedKeyPaths.forEach((key) => {
    updatedContent[key] = replacements.get(content[key]);
  });

  return updatedContent;
};

/**
 * Work out what renaming an entry means for the entries referencing it: see
 * {@link collectRenameTargets}.
 * @param {object} args Arguments for {@link collectRenameTargets}.
 * @param {InternalCollection} args.collection Collection of the renamed entry.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the renamed entry.
 * @param {Entry} [args.originalEntry] Renamed entry as it was before the save.
 * @param {Entry} args.savingEntry Renamed entry being saved.
 * @param {boolean} [args.components] Whether to update the references made by editor components.
 * @param {Set<string>} [args.excludeIds] IDs of further entries to leave alone.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] Function listing the entries to
 * look into in a collection, the published ones by default.
 * @returns {{ targets: CascadeTarget[], failures: CascadeTarget[] }} Referencing entries with their
 * references updated, and those holding a reference made by an editor component that can’t be
 * updated safely.
 */
export const planCascadeRename = ({
  collection,
  collectionFile,
  originalEntry,
  savingEntry,
  components = true,
  excludeIds: otherExcludedIds = new Set(),
  getEntries,
}) => {
  /** @type {Map<string, CascadeTarget>} */
  const targets = new Map();
  /** @type {Map<string, CascadeTarget>} */
  const failures = new Map();

  if (!originalEntry || originalEntry.slug === savingEntry.slug) {
    return { targets: [], failures: [] };
  }

  const target = { collectionName: collection.name, fileName: collectionFile?.name };
  const relations = getReferencingRelationFields(target);
  const componentFields = components ? getComponentReferenceFields(target) : [];

  if (!relations.length && !componentFields.length) {
    return { targets: [], failures: [] };
  }

  const {
    _i18n: {
      canonicalSlug: { key: canonicalSlugKey },
    },
  } = collectionFile ?? collection;

  const renamedEntry = createRenamedEntry({ originalEntry, savingEntry, canonicalSlugKey });

  // The entry’s own companion files are saved along with it
  const excludeIds = new Set([
    originalEntry.id,
    ...otherExcludedIds,
    ...getExistingCompanionFileEntries(collection.name, [originalEntry]).map(({ id }) => id),
  ]);

  /**
   * Get the values identifying the renamed entry that change in the given locale.
   * @param {RelationField} fieldConfig Relation field configuration.
   * @param {InternalLocaleCode} locale Locale of the entries holding the field.
   * @returns {Map<any, any>} Map of old value to new value.
   */
  const getReplacements = (fieldConfig, locale) =>
    getReplacementMap({ ...target, fieldConfig, originalEntry, renamedEntry, locale });

  relations.forEach((relation) => {
    const { fieldConfig } = relation;

    collectCascadeTargets({
      relation,
      excludeIds,
      getEntries,
      targets,
      /**
       * Get the values that change in the given locale.
       * @param {InternalLocaleCode} locale Locale of the entries holding the field.
       * @returns {Map<any, any>} Map of old value to new value.
       */
      getLocaleValues: (locale) => getReplacements(fieldConfig, locale),
      /**
       * Get the function that replaces the outdated references in an entry’s content.
       * @returns {CascadeContentUpdater<Map<any, any>>} Content updater.
       */
      getContentUpdater:
        () =>
        ({ content, values: replacements }) =>
          replaceReferences({ content, relation, replacements }),
    });
  });

  collectComponentCascadeTargets({
    groups: componentFields,
    target,
    collection,
    /**
     * List the values of the renamed entry that change.
     * @param {RelationField} fieldConfig Relation field configuration of a component.
     * @param {InternalLocaleCode} locale Locale of the entries holding the field.
     * @returns {[any, { newValue: any }][]} Old values and changes.
     */
    getChanges: (fieldConfig, locale) =>
      [...getReplacements(fieldConfig, locale)].map(([oldValue, newValue]) => [
        oldValue,
        { newValue },
      ]),
    excludeIds,
    getEntries,
    targets,
    /**
     * Get the function that records the entries holding a reference that can’t be updated.
     * @param {object} source Source.
     * @param {Entry} source.sourceEntry Entry holding the component.
     * @param {ResolvedRichTextField[]} source.fields Fields of its collection.
     * @returns {ComponentResultHandler} Handler.
     */
    getResultHandler:
      ({ sourceEntry, fields: [{ sourceCollection, sourceCollectionFile }] }) =>
      (result) => {
        if (result.failures.length) {
          failures.set(sourceEntry.id, {
            entry: sourceEntry,
            collection: sourceCollection,
            collectionFile: sourceCollectionFile,
          });
        }
      },
  });

  return { targets: [...targets.values()], failures: [...failures.values()] };
};

/**
 * Find the entries referencing an entry whose slug has been edited, which have to be rewritten so
 * their references keep pointing at it. See {@link buildCascadeChanges}.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the renamed entry.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the renamed entry.
 * @param {Entry} [args.originalEntry] Renamed entry as it was before the save. `undefined` for a
 * new entry, which nothing can reference yet.
 * @param {Entry} args.savingEntry Renamed entry being saved.
 * @param {boolean} [args.components] Whether to update the references made by editor components.
 * `false` reproduces the files earlier versions of the CMS wrote.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] Function listing the entries to
 * look into in a collection, the published ones by default.
 * @returns {CascadeTarget[]} Referencing entries, with their references updated.
 */
export const collectRenameTargets = (args) => planCascadeRename(args).targets;

/**
 * Build the file changes that keep Relation field references pointing at an entry whose slug has
 * been edited, the way a database cascades an update of a referenced key to the rows referencing
 * it. Nothing is written for an entry whose references still resolve, so a save that doesn’t rename
 * anything costs a single comparison.
 *
 * References are matched on the value the Relation field stores, which is the entry slug unless a
 * `value_field` is configured. A `value_field` pointing at a content field doesn’t depend on the
 * slug, so those references are left alone; one combining the slug with other fields, such as
 * `{{locale}}/{{slug}}`, is recomputed in full.
 *
 * A referencing entry that is read-only can’t be rewritten, so the rename is refused rather than
 * leaving that entry pointing at an entry that no longer exists under that name.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the renamed entry.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the renamed entry.
 * @param {Entry} [args.originalEntry] Renamed entry as it was before the save. `undefined` for a
 * new entry, which nothing can reference yet.
 * @param {Entry} args.savingEntry Renamed entry being saved.
 * @param {SavingEntryUpdater} [args.updateEntry] Function to make other changes to a referencing
 * entry that belong to the same commit.
 * @param {IndexedDB} [args.cacheDB] Pre-opened file-cache database to reuse.
 * @param {Set<string>} [args.excludeIds] IDs of further entries to leave alone.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] Function listing the entries to
 * look into in a collection, the published ones by default.
 * @param {Entry[]} [args.originalEntries] Versions of the referencing entries before the change, if
 * they’re not the published ones: see `buildTargetChanges()`.
 * @returns {Promise<{ changes: FileChange[], savingEntries: Entry[] }>} Collected changes and the
 * entries to be saved.
 * @throws {Error} When a referencing entry is read-only, or holds a reference made by an editor
 * component that can’t be updated safely, with a message naming the entries.
 */
export const buildCascadeChanges = async ({
  collection,
  collectionFile,
  originalEntry,
  savingEntry,
  updateEntry = async (entry) => entry,
  cacheDB,
  excludeIds,
  getEntries,
  originalEntries,
}) => {
  /** @type {{ changes: FileChange[], savingEntries: Entry[] }} */
  const noChanges = { changes: [], savingEntries: [] };

  const { targets, failures } = planCascadeRename({
    collection,
    collectionFile,
    originalEntry,
    savingEntry,
    excludeIds,
    getEntries,
  });

  if (!targets.length && !failures.length) {
    return noChanges;
  }

  // An entry can also be locked by another collection it belongs to. Only the `readonly` option
  // counts, as explained in `isEntryReadonly()`
  const readonlyTargets = targets.filter(
    (target) =>
      isConfigReadonly({ collection: target.collection, collectionFile: target.collectionFile }) ||
      isEntryReadonly(target.entry),
  );

  /**
   * Throw an error naming the given entries.
   * @param {string} key Message key.
   * @param {CascadeTarget[]} items Entries.
   * @returns {never} Never returns.
   * @throws {Error} Always.
   */
  const refuse = (key, items) => {
    const entries = items
      .map((target) => getReadonlyEntryLabel(target.entry, target.collection))
      .join(', ');

    throw new Error(_(key, { values: { entries } }));
  };

  if (readonlyTargets.length) {
    refuse('cannot_rename_referenced_entry', readonlyTargets);
  }

  if (failures.length) {
    refuse('cannot_rename_component_referenced_entry', failures);
  }

  return buildTargetChanges({
    targets: await Promise.all(
      targets.map(async (target) => ({
        ...target,
        entry: await updateEntry(target.entry, target.collection, target.collectionFile),
      })),
    ),
    cacheDB,
    originalEntries,
  });
};
