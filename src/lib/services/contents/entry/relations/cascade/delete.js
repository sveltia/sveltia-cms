import { _ } from '@sveltia/i18n';
import { unique } from '@sveltia/utils/array';

import { getExistingCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import {
  buildTargetChanges,
  compactList,
  dedupeBlockers,
  getFieldBlockers,
} from '$lib/services/contents/entry/cascade';
import { createSyntheticDraft } from '$lib/services/contents/entry/changes';
import { ITEM_INDEX_SUFFIX_REGEX } from '$lib/services/contents/entry/key-paths';
import {
  getReferencingRelationFields,
  getRelationKeyPaths,
} from '$lib/services/contents/entry/relations';
import { collectCascadeTargets } from '$lib/services/contents/entry/relations/cascade';
import {
  collectComponentCascadeTargets,
  getComponentReferenceFields,
} from '$lib/services/contents/entry/relations/cascade/components';
import { getOwnedValues } from '$lib/services/contents/fields/relation/helpers/ownership';
import { planInstanceUpdate } from '$lib/services/contents/fields/rich-text/instances/update';
import { getFieldLabel } from '$lib/services/contents/i18n/options';
import { flattenKeys } from '$lib/services/utils/object';
import { getPublishedVersion } from '$lib/services/workflow';

/**
 * @import { IndexedDB } from '@sveltia/utils/storage';
 * @import {
 * CascadeDeleteBlocker,
 * CascadeDeletePlan,
 * CascadeTarget,
 * Entry,
 * FileChange,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalLocaleCode,
 * ResolvedRelationField,
 * ResolvedRichTextField,
 * } from '$lib/types/private';
 * @import { FieldKeyPath, RelationField } from '$lib/types/public';
 * @import {
 * ComponentResultHandler,
 * } from '$lib/services/contents/entry/relations/cascade/components';
 * @import {
 * ComponentReference,
 * ComponentStep,
 * } from '$lib/services/contents/entry/relations/component-references';
 * @import { ReferenceTarget } from '$lib/services/contents/entry/relations/components';
 * @import { ReferenceUpdate } from '$lib/services/contents/fields/rich-text/instances/update';
 * @import { CascadeContentUpdater } from '$lib/services/contents/entry/relations/cascade';
 */

/**
 * Get the values identifying the entries being deleted in a Relation field, for entries holding
 * the field in the given locale.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Relation field config.
 * @param {string} [args.collectionName] Collection of the deleted entries. Required for a field
 * with the `collections` option.
 * @param {string} [args.fileName] File of the deleted entries, for a file/singleton collection.
 * @param {Entry[]} args.entries Entries being deleted.
 * @param {InternalLocaleCode} args.locale Locale of the entries holding the field.
 * @returns {Set<any>} Stored values.
 */
export const getDeletedValues = (args) => new Set(getOwnedValues(args));

/**
 * Remove the references to the deleted entries from a copy of the given content map. A single-value
 * field is left empty, the way the editor leaves it when nothing is selected; a multi-value field
 * loses the values in question and has its remaining items renumbered, since they are stored under
 * consecutive indexes.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Flattened entry content. Not modified.
 * @param {ResolvedRelationField} args.relation Relation field to update.
 * @param {Set<any>} args.values Values to remove.
 * @returns {{ content: FlattenedEntryContent, fieldKeyPaths: FieldKeyPath[] } | undefined} Updated
 * content and the key paths of the fields that lost a reference — the field itself rather than an
 * item within it, which is what the validator looks at — or `undefined` if the content holds no
 * reference to the deleted entries.
 */
export const removeReferences = ({ content, relation, values }) => {
  const { keyPath, valuePattern, multiple } = relation;

  const staleKeyPaths = getRelationKeyPaths({ content, keyPath, valuePattern, multiple }).filter(
    (key) => values.has(content[key]),
  );

  if (!staleKeyPaths.length) {
    return undefined;
  }

  const updatedContent = { ...content };

  if (!multiple) {
    staleKeyPaths.forEach((key) => {
      // A field whose `value_field` is a number holds `null` when unselected, like the editor’s
      // unselected option
      updatedContent[key] = typeof content[key] === 'number' ? null : '';
    });

    return { content: updatedContent, fieldKeyPaths: staleKeyPaths };
  }

  // The field occurs once per list item when it’s nested in a list, so there can be several lists
  // to compact, each under its own key path
  const listKeyPaths = /** @type {FieldKeyPath[]} */ (
    unique(staleKeyPaths.map((key) => key.replace(ITEM_INDEX_SUFFIX_REGEX, '')))
  );

  /**
   * Check whether an item holds a reference to a deleted entry.
   * @param {FieldKeyPath} _key Item key path.
   * @param {any} value Stored value.
   * @returns {boolean} Result.
   */
  const isStale = (_key, value) => values.has(value);

  listKeyPaths.forEach((listKeyPath) => {
    compactList({ content: updatedContent, listKeyPath, isStale });
  });

  return { content: updatedContent, fieldKeyPaths: listKeyPaths };
};

/**
 * Check the fields that lost a reference against their own validation rules, such as `required`
 * and `min`, and describe each one that no longer passes. See {@link getFieldBlockers}.
 * @param {object} args Arguments.
 * @param {any} args.draft Synthetic draft for the entry holding the fields.
 * @param {Entry} args.entry Entry holding the fields, as stored.
 * @param {ResolvedRelationField} args.relation Relation field.
 * @param {InternalLocaleCode} args.locale Locale of the updated content.
 * @param {FlattenedEntryContent} args.content Updated content.
 * @param {FieldKeyPath[]} args.fieldKeyPaths Key paths of the fields to check.
 * @returns {CascadeDeleteBlocker[]} Blockers, one per invalid field.
 */
export const getBlockers = ({ draft, entry, relation, locale, content, fieldKeyPaths }) =>
  getFieldBlockers({
    draft,
    entry,
    collection: relation.sourceCollection,
    collectionFile: relation.sourceCollectionFile,
    locale,
    content,
    fields: new Map(fieldKeyPaths.map((keyPath) => [keyPath, relation.fieldConfig])),
  });

/**
 * Remove the references to the deleted entries from every entry holding the given Relation field,
 * collecting the results into the shared target map so that an entry referencing the deleted
 * entries through more than one field is only written once, and noting every field the removal
 * would leave invalid.
 * @param {object} args Arguments.
 * @param {ResolvedRelationField} args.relation Relation field to update.
 * @param {Entry[]} args.entries Entries being deleted.
 * @param {Set<string>} args.deletedIds IDs of the entries being deleted.
 * @param {string} args.collectionName Collection of the deleted entries.
 * @param {string} [args.fileName] File of the deleted entries.
 * @param {Map<string, CascadeTarget>} args.targets Cascade targets, keyed by entry ID.
 * @param {CascadeDeleteBlocker[]} args.blockers Blockers found so far.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] Function listing the entries to
 * look into in a collection, the published ones by default.
 */
const collectDeleteTargets = ({
  relation,
  entries,
  deletedIds,
  collectionName,
  fileName,
  targets,
  blockers,
  getEntries,
}) => {
  const { fieldConfig, sourceCollection, sourceCollectionFile } = relation;

  collectCascadeTargets({
    relation,
    excludeIds: deletedIds,
    getEntries,
    targets,
    /**
     * Get the values identifying the entries being deleted in the given locale.
     * @param {InternalLocaleCode} locale Locale of the entries holding the field.
     * @returns {Set<any>} Stored values.
     */
    getLocaleValues: (locale) =>
      getDeletedValues({ fieldConfig, collectionName, fileName, entries, locale }),
    /**
     * Get the function that removes the references to the deleted entries from an entry’s content
     * and notes every field the removal would leave invalid.
     * @param {Entry} sourceEntry Entry holding the field.
     * @returns {CascadeContentUpdater<Set<any>>} Content updater.
     */
    getContentUpdater: (sourceEntry) => {
      const draft = createSyntheticDraft({
        collection: sourceCollection,
        collectionFile: sourceCollectionFile,
        isIndexFile: isCollectionIndexFile(sourceCollection, sourceEntry),
      });

      return ({ locale, content, values }) => {
        const result = removeReferences({ content, relation, values });

        if (!result) {
          return undefined;
        }

        blockers.push(
          ...getBlockers({
            draft,
            entry: sourceEntry,
            relation,
            locale,
            content: result.content,
            fieldKeyPaths: result.fieldKeyPaths,
          }),
        );

        return result.content;
      };
    },
  });
};

/**
 * Get the key path of the field a reference is in, within its component.
 * @param {ComponentReference} reference Reference.
 * @returns {FieldKeyPath} Key path of the field itself rather than an item within it, which is what
 * the validator looks at.
 */
const getFieldKeyPath = ({ relationKeyPath, relationFieldConfig }) =>
  relationFieldConfig.multiple
    ? relationKeyPath.replace(ITEM_INDEX_SUFFIX_REGEX, '')
    : relationKeyPath;

/**
 * Describe the fields of an editor component that would be left invalid without their references,
 * or whose references can’t be removed.
 * @param {object} args Arguments.
 * @param {any} args.draft Synthetic draft for the entry holding the component.
 * @param {Entry} args.entry Entry holding the component, as stored.
 * @param {InternalCollection} args.collection Collection of that entry.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of that entry.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {ComponentReference[]} args.references All the references the content had.
 * @param {ReferenceUpdate[]} args.updates References being removed.
 * @param {ReferenceUpdate[]} args.failures Those that can’t be removed.
 * @returns {CascadeDeleteBlocker[]} Blockers.
 */
const getComponentBlockers = ({
  draft,
  entry,
  collection,
  collectionFile,
  locale,
  references,
  updates,
  failures,
}) => {
  /**
   * Get the identity of the instance a reference is in, among those in the same value. Instances in
   * different RichText fields of a component can be at the same position.
   * @param {ComponentReference} reference Reference.
   * @returns {string} Identity.
   */
  const getInstanceId = ({ steps }) =>
    steps
      .map(
        ({ instance, position, propKeyPath = '' }) =>
          `${propKeyPath}:${instance?.index ?? position}`,
      )
      .join('/');

  return [...Map.groupBy(updates, ({ reference }) => reference.keyPath)].flatMap(
    ([keyPath, group]) => {
      // Numbered in the order they appear, so the same instance in another locale has the same one
      const ids = [...new Set(references.filter((r) => r.keyPath === keyPath).map(getInstanceId))];

      return [...Map.groupBy(group, ({ reference }) => getInstanceId(reference))].flatMap(
        ([instanceId, instanceUpdates]) => {
          const [{ reference }] = instanceUpdates;
          const { def, props } = /** @type {ComponentStep} */ (reference.steps.at(-1));
          const content = flattenKeys(planInstanceUpdate(props, instanceUpdates).props);
          const rootFieldLabel = getFieldLabel({ config: reference.fieldConfig });

          /** @type {Map<FieldKeyPath, RelationField>} */
          const fields = new Map(
            instanceUpdates.map(({ reference: r }) => [getFieldKeyPath(r), r.relationFieldConfig]),
          );

          /**
           * Name the field of a component.
           * @param {any} fieldConfig Field configuration.
           * @param {FieldKeyPath} relationKeyPath Key path within the component.
           * @returns {{ fieldLabel: string, keyPath: string }} Label and unique key path.
           */
          const describe = (fieldConfig, relationKeyPath) => ({
            fieldLabel: [rootFieldLabel, def.label, getFieldLabel({ config: fieldConfig })].join(
              ' › ',
            ),
            keyPath: `${keyPath}:${ids.indexOf(instanceId)}:${relationKeyPath}`,
          });

          const args = {
            // The conditions and groups of the component’s fields, rather than the entry’s
            draft: { ...draft, fields: def.fields },
            entry,
            collection,
            collectionFile,
            locale,
            content,
            componentName: def.id,
            describe,
          };

          const failedPaths = new Set(
            instanceUpdates
              .filter((update) => failures.includes(update))
              .map(({ reference: r }) => getFieldKeyPath(r)),
          );

          return [
            ...getFieldBlockers({ ...args, fields }),
            ...getFieldBlockers({
              ...args,
              fields: new Map([...fields].filter(([path]) => failedPaths.has(path))),
              message: _('cannot_update_component_reference'),
            }),
          ];
        },
      );
    },
  );
};

/**
 * Like {@link collectDeleteTargets}, for the references made by the Relation fields of editor
 * components.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the deleted entries.
 * @param {ReferenceTarget} args.target Target.
 * @param {Entry[]} args.entries Entries being deleted.
 * @param {Set<string>} args.deletedIds IDs of the entries being deleted.
 * @param {Map<string, CascadeTarget>} args.targets Cascade targets, keyed by entry ID.
 * @param {CascadeDeleteBlocker[]} args.blockers Blockers found so far.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] Function listing the entries to
 * look into in a collection, the published ones by default.
 */
const collectComponentDeleteTargets = ({
  collection,
  target,
  entries,
  deletedIds,
  targets,
  blockers,
  getEntries,
}) => {
  collectComponentCascadeTargets({
    groups: getComponentReferenceFields(target),
    target,
    collection,
    /**
     * List the values of the deleted entries, which are to be removed.
     * @param {RelationField} fieldConfig Relation field configuration of a component.
     * @param {InternalLocaleCode} locale Locale of the entries holding the field.
     * @returns {[any, object][]} Values and changes.
     */
    getChanges: (fieldConfig, locale) =>
      [...getDeletedValues({ ...target, fieldConfig, entries, locale })].map((value) => [
        value,
        {},
      ]),
    excludeIds: deletedIds,
    getEntries,
    targets,
    /**
     * Get the function that notes what stands in the way of removing the references from an entry.
     * @param {object} source Source.
     * @param {Entry} source.sourceEntry Entry holding the component.
     * @param {ResolvedRichTextField[]} source.fields Fields of its collection.
     * @returns {ComponentResultHandler} Handler.
     */
    getResultHandler: ({ sourceEntry, fields }) => {
      const [{ sourceCollection, sourceCollectionFile }] = fields;

      const draft = createSyntheticDraft({
        collection: sourceCollection,
        collectionFile: sourceCollectionFile,
        isIndexFile: isCollectionIndexFile(sourceCollection, sourceEntry),
      });

      return (result) => {
        blockers.push(
          ...getComponentBlockers({
            draft,
            entry: sourceEntry,
            collection: sourceCollection,
            collectionFile: sourceCollectionFile,
            ...result,
          }),
        );
      };
    },
  });
};

/**
 * Get every version of the entries being deleted that a reference can point at. Under Editorial
 * Workflow, an entry being edited in a pull request may have been renamed there, or had the field
 * its `value_field` points at edited, while the published entries still reference it as it stands
 * on the configured branch, so its published version is looked at as well. Its own version can’t
 * be left out either: the pull request may have brought the referencing entries along with it.
 * @param {Entry[]} entries Entries being deleted.
 * @returns {Entry[]} Entries, followed by the published versions of the unpublished ones.
 */
export const getDeletedVersions = (entries) => {
  const published = entries.flatMap((entry) => {
    const version = getPublishedVersion(entry);

    return version && !entries.includes(version) ? [version] : [];
  });

  return published.length ? [...entries, ...new Set(published)] : entries;
};

/**
 * Plan with nothing to update and nothing blocking the deletion.
 * @type {CascadeDeletePlan}
 */
export const EMPTY_CASCADE_DELETE_PLAN = { targets: [], blockers: [] };

/**
 * Work out what deleting the given entries means for the entries referencing them through Relation
 * fields, the way a database cascades a delete to the rows referencing the deleted key: each
 * reference is removed, unless doing so would leave the referencing field in breach of its own
 * validation rules — a `required` field with nothing left selected, a multi-value field with fewer
 * than `min` items — in which case the deletion is reported as blocked, so the referencing entries
 * stay valid. Nothing is planned for an entry no one references, so a deletion in a collection no
 * Relation field points at costs a single lookup.
 *
 * The plan is computed from the entries as currently loaded; it’s meant to be shown for
 * confirmation and then carried out with {@link buildCascadeDeleteChanges} straight away.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the entries being deleted.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the entries being
 * deleted.
 * @param {Entry[]} args.entries Entries being deleted.
 * @param {boolean} [args.components] Whether to remove the references made by editor components.
 * `false` reproduces the files earlier versions of the CMS wrote.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] Function listing the entries to
 * look into in a collection, the published ones by default.
 * @returns {CascadeDeletePlan} Plan.
 */
export const planCascadeDelete = ({
  collection,
  collectionFile,
  entries,
  components = true,
  getEntries,
}) => {
  /** @type {Map<string, CascadeTarget>} */
  const targets = new Map();
  /** @type {CascadeDeleteBlocker[]} */
  const blockers = [];

  if (entries.length) {
    const versions = getDeletedVersions(entries);

    // The companion files of the entries are deleted with them
    const deletedIds = new Set(
      [...versions, ...getExistingCompanionFileEntries(collection.name, versions)].map(
        ({ id }) => id,
      ),
    );

    const target = { collectionName: collection.name, fileName: collectionFile?.name };

    getReferencingRelationFields(target).forEach((relation) => {
      collectDeleteTargets({
        relation,
        entries: versions,
        deletedIds,
        collectionName: collection.name,
        fileName: collectionFile?.name,
        targets,
        blockers,
        getEntries,
      });
    });

    if (components) {
      collectComponentDeleteTargets({
        collection,
        target,
        entries: versions,
        deletedIds,
        targets,
        blockers,
        getEntries,
      });
    }
  }

  return { targets: [...targets.values()], blockers: dedupeBlockers(blockers) };
};

/**
 * Run {@link planCascadeDelete} and throw if anything blocks the deletion.
 * @param {object} args Arguments for {@link planCascadeDelete}.
 * @param {InternalCollection} args.collection Collection of the entries being deleted.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file of the entries being
 * deleted.
 * @param {Entry[]} args.entries Entries being deleted.
 * @param {string} message Error message used when the deletion is blocked.
 * @returns {CascadeTarget[]} Targets from the plan.
 * @throws {Error} When removing the references would leave another entry invalid. The blockers are
 * attached as the error’s `cause`.
 */
export const planCascadeDeleteOrThrow = (args, message) => {
  const { targets, blockers } = planCascadeDelete(args);

  if (blockers.length) {
    throw new Error(message, { cause: blockers });
  }

  return targets;
};

/**
 * Build the file changes that carry out a {@link planCascadeDelete} plan, so that the references
 * are removed in the same commit as the entries they point at.
 * @param {object} args Arguments.
 * @param {CascadeTarget[]} args.targets Targets from the plan. A caller that has already rewritten
 * some of the entries as part of the same operation leaves those out, so that no file is written
 * twice.
 * @param {IndexedDB} [args.cacheDB] Pre-opened file-cache database to reuse.
 * @returns {Promise<{ changes: FileChange[], savingEntries: Entry[] }>} Collected changes and the
 * entries to be saved.
 */
export const buildCascadeDeleteChanges = async ({ targets, cacheDB }) =>
  buildTargetChanges({ targets, cacheDB });
