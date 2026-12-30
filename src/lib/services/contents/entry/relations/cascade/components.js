/**
 * Update the references made by the Relation fields of editor components, whose values are stored
 * in the body, when the entries they refer to are renamed or deleted.
 */

import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { ITEM_INDEX_SUFFIX_REGEX } from '$lib/services/contents/entry/key-paths';
import { collectCascadeTargets } from '$lib/services/contents/entry/relations/cascade';
import { createComponentReferenceScanner } from '$lib/services/contents/entry/relations/component-references';
import { getReferencingRichTextFields } from '$lib/services/contents/entry/relations/components';
import { updateComponentValue } from '$lib/services/contents/fields/rich-text/instances/update';
import { getFieldSyntax } from '$lib/services/contents/fields/rich-text/syntax';
import { getOrCreate } from '$lib/services/utils/cache';
import { isWorkflowEnabled } from '$lib/services/workflow';

/**
 * @import {
 * ComponentReference,
 * } from '$lib/services/contents/entry/relations/component-references';
 * @import { ReferenceTarget } from '$lib/services/contents/entry/relations/components';
 * @import { ReferenceUpdate } from '$lib/services/contents/fields/rich-text/instances/update';
 * @import {
 * CascadeTarget,
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalLocaleCode,
 * ResolvedRichTextField,
 * } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 * @import { CascadeContentUpdater } from '$lib/services/contents/entry/relations/cascade';
 */

/**
 * Get the RichText fields whose editor components can reference the target, grouped by the
 * collection and collection file holding them.
 * @param {ReferenceTarget} target Target.
 * @returns {ResolvedRichTextField[][]} Groups. Empty if nothing can reference the target, in which
 * case no entry has to be looked into.
 */
export const getComponentReferenceFields = (target) => [
  ...Map.groupBy(
    getReferencingRichTextFields(target),
    ({ sourceCollection, sourceCollectionFile }) =>
      `${sourceCollection.name}\0${sourceCollectionFile?.name ?? ''}`,
  ).values(),
];

/**
 * @callback GetReferenceChange
 * @param {RelationField} fieldConfig Configuration of the Relation field of the component.
 * @param {string | number | boolean} value Value.
 * @param {InternalLocaleCode} locale Locale of the content holding the value.
 * @returns {{ newValue?: string | number | boolean } | undefined} Change to be made to the value,
 * without `newValue` to remove it, or `undefined` if the value doesn’t stand for the target.
 */

/**
 * Get the identity of a reference, which doesn’t change when its value is updated.
 * @param {ComponentReference} reference Reference.
 * @param {string | number | boolean} value Value.
 * @returns {string} Identity.
 */
const getSignature = ({ keyPath, steps, relationKeyPath }, value) =>
  JSON.stringify([
    keyPath,
    steps.map(({ def }) => def.id),
    relationKeyPath.replace(ITEM_INDEX_SUFFIX_REGEX, ''),
    String(value),
  ]);

/**
 * Check that the references found in the new content are the ones expected: none of the outdated
 * ones is left, and the others are unchanged.
 * @param {ComponentReference[]} before References found before the update.
 * @param {ComponentReference[]} after References found afterwards.
 * @param {ReferenceUpdate[]} updates Updates.
 * @returns {boolean} Result.
 */
const areExpectedReferences = (before, after, updates) => {
  const updateMap = new Map(updates.map((update) => [update.reference, update]));

  /**
   * Get the signatures of the references holding a value.
   * @param {[ComponentReference, any][]} items References with their values.
   * @returns {string} Signatures.
   */
  const getSignatures = (items) =>
    items
      // A cleared field holds an empty value
      .filter(([, value]) => value !== '')
      .map(([reference, value]) => getSignature(reference, value))
      .join('\n');

  const expected = before.flatMap((reference) => {
    const update = updateMap.get(reference);
    const value = update ? update.newValue : reference.value;

    return value === undefined
      ? []
      : [/** @type {[ComponentReference, any]} */ ([reference, value])];
  });

  return getSignatures(expected) === getSignatures(after.map((r) => [r, r.value]));
};

/**
 * Create a function updating the references made by editor components in entries.
 * @param {object} args Arguments.
 * @param {ReferenceTarget} args.target Target.
 * @param {InternalCollection} args.collection Collection of the renamed or deleted entries.
 * @param {GetReferenceChange} args.getChange Function telling what to do with each value.
 * @returns {(args: { entry: Entry, fields: ResolvedRichTextField[], locale: InternalLocaleCode,
 * content: FlattenedEntryContent }) => { content: FlattenedEntryContent | undefined, references:
 * ComponentReference[], updates: ReferenceUpdate[], failures: ReferenceUpdate[] }} Function taking
 * an entry, the fields of its collection and its content in one locale. It returns the new content,
 * if any value has changed, all the references the content had, the updates found, and those that
 * couldn’t be made.
 */
export const createComponentReferenceUpdater = ({ target, collection, getChange }) => {
  const findReferences = createComponentReferenceScanner({
    target,
    includeUnreadable: true,
    /**
     * Collect every value, so the unchanged ones can be checked afterwards.
     * @returns {boolean} Result.
     */
    isReference: () => true,
  });

  // A pull request replaces a file holding all the entries with the one entry, which the
  // configuration check can’t tell for components. See `checkArrayFileWorkflowRelation()`
  const useWorkflow = isWorkflowEnabled(collection);

  return ({ entry, fields, locale, content }) => {
    const [{ sourceCollection, sourceCollectionFile }] = fields;

    /**
     * Find the references in the given content.
     * @param {FlattenedEntryContent} values Content.
     * @returns {ComponentReference[]} References.
     */
    const scan = (values) =>
      findReferences({
        entry: {
          ...entry,
          locales: { ...entry.locales, [locale]: { ...entry.locales[locale], content: values } },
        },
        fields,
        locale,
      });

    const references = scan(content);

    const updates = references.flatMap((reference) => {
      // An empty value stands for no entry
      const change =
        reference.value === ''
          ? undefined
          : getChange(reference.relationFieldConfig, reference.value, locale);

      return change ? [{ reference, ...change }] : [];
    });

    if (useWorkflow && entry.arrayIndex !== undefined) {
      return { content: undefined, references, updates, failures: updates };
    }

    /** @type {ReferenceUpdate[]} */
    const failures = [];
    /** @type {FlattenedEntryContent} */
    let newContent = content;

    Map.groupBy(updates, ({ reference }) => reference.keyPath).forEach((group, keyPath) => {
      const [{ reference }] = group;

      const value = updateComponentValue({
        value: content[keyPath],
        fieldConfig: reference.fieldConfig,
        syntax: getFieldSyntax({
          fieldConfig: reference.fieldConfig,
          keyPath,
          draft: /** @type {any} */ ({
            collection: sourceCollection,
            collectionFile: sourceCollectionFile,
            isIndexFile: isCollectionIndexFile(sourceCollection, entry),
          }),
        }),
        updates: group,
      });

      const updatedContent = value === undefined ? undefined : { ...newContent, [keyPath]: value };

      if (
        updatedContent &&
        areExpectedReferences(
          references.filter((r) => r.keyPath === keyPath),
          scan(updatedContent).filter((r) => r.keyPath === keyPath),
          group,
        )
      ) {
        newContent = updatedContent;
      } else {
        failures.push(...group);
      }
    });

    return {
      content: newContent === content ? undefined : newContent,
      references,
      updates,
      failures,
    };
  };
};

/**
 * Create a function looking up what to do with each value of a component’s Relation field, from a
 * list of values for each Relation field configuration and locale, which are compared as strings,
 * as a component reads them as such.
 * @param {(fieldConfig: RelationField, locale: InternalLocaleCode) => [value: any, change:
 * { newValue?: any }][]} getChanges Function listing the values standing for the target and what to
 * do with them.
 * @returns {GetReferenceChange} Function.
 */
export const createChangeLookup = (getChanges) => {
  /** @type {Map<RelationField, Map<InternalLocaleCode, Map<string, { newValue?: any }>>>} */
  const cache = new Map();

  return (fieldConfig, value, locale) =>
    getOrCreate(
      getOrCreate(cache, fieldConfig, () => new Map()),
      locale,
      () =>
        new Map(
          getChanges(fieldConfig, locale)
            // An empty value stands for no entry
            .filter(([key]) => !['', null, undefined].includes(key))
            .map(([key, change]) => [String(key), change]),
        ),
    ).get(String(value));
};

/**
 * @callback ComponentResultHandler
 * @param {ReturnType<ReturnType<typeof createComponentReferenceUpdater>> &
 * { locale: InternalLocaleCode }} result Result of updating one locale of a source entry.
 * @returns {void}
 */

/**
 * Update the references made by the Relation fields of editor components in every entry that may
 * hold one, collecting the results into the shared target map. See {@link collectCascadeTargets}.
 * @param {object} args Arguments.
 * @param {ResolvedRichTextField[][]} args.groups Fields from {@link getComponentReferenceFields}.
 * @param {ReferenceTarget} args.target Target.
 * @param {InternalCollection} args.collection Collection of the renamed or deleted entries.
 * @param {Parameters<typeof createChangeLookup>[0]} args.getChanges See
 * {@link createChangeLookup}.
 * @param {Set<string>} args.excludeIds IDs of the entries never to update.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] See `getCandidateEntries()`.
 * @param {Map<string, CascadeTarget>} args.targets Cascade targets, keyed by entry ID.
 * @param {(args: { sourceEntry: Entry, fields: ResolvedRichTextField[] }) =>
 * ComponentResultHandler} args.getResultHandler Function called once for each source entry, which
 * returns a function to handle the result of each of its locales.
 */
export const collectComponentCascadeTargets = ({
  groups,
  target,
  collection,
  getChanges,
  excludeIds,
  getEntries,
  targets,
  getResultHandler,
}) => {
  if (!groups.length) {
    return;
  }

  const updateReferences = createComponentReferenceUpdater({
    target,
    collection,
    getChange: createChangeLookup(getChanges),
  });

  groups.forEach((fields) => {
    collectCascadeTargets({
      relation: /** @type {any} */ (fields[0]),
      excludeIds,
      getEntries,
      targets,
      /**
       * The values depend on the Relation field of each component, which is only known once the
       * body has been read.
       * @returns {{ size: number }} Anything with a size, so every entry is looked into.
       */
      getLocaleValues: () => ({ size: 1 }),
      /**
       * Get the function that updates the references in an entry’s body.
       * @param {Entry} sourceEntry Entry holding the field.
       * @returns {CascadeContentUpdater<{ size: number }>} Content updater.
       */
      getContentUpdater: (sourceEntry) => {
        const handleResult = getResultHandler({ sourceEntry, fields });

        return ({ locale, content }) => {
          // Pick up any update another Relation field has already made to the same entry
          const entry = targets.get(sourceEntry.id)?.entry ?? sourceEntry;
          const result = updateReferences({ entry, fields, locale, content });

          handleResult({ ...result, locale });

          return result.content;
        };
      },
    });
  });
};
