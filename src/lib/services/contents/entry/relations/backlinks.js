import { compare } from '@sveltia/utils/string';

import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
import { parseCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { getMainEntry } from '$lib/services/contents/collection/companions';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { getEntryLocaleFile } from '$lib/services/contents/entry/paths';
import {
  getReferencingRelationFields,
  getRelationValues,
} from '$lib/services/contents/entry/relations';
import { createComponentReferenceScanner } from '$lib/services/contents/entry/relations/component-references';
import { getReferencingRichTextFields } from '$lib/services/contents/entry/relations/components';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getOwnedValues } from '$lib/services/contents/fields/relation/helpers/ownership';
import { getFieldLabel } from '$lib/services/contents/i18n/options';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import {
 * Entry,
 * EntryBacklink,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * ResolvedRichTextField,
 * } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

/**
 * Get the entries of the collection, or file, holding a referencing field, with the entry each is
 * listed as.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.sourceCollection Collection holding the field.
 * @param {InternalCollectionFile} [args.sourceCollectionFile] Collection file holding the field.
 * @param {Entry} args.target Target entry.
 * @param {Set<string>} args.seenEntryIds IDs of the entries already listed.
 * @returns {{ sourceEntry: Entry, listedEntry: Entry }[]} Entries that can be listed.
 */
const getSourceEntries = ({ sourceCollection, sourceCollectionFile, target, seenEntryIds }) => {
  const sourceCollectionName = sourceCollection.name;
  const sourceFileName = sourceCollectionFile?.name;
  // A field in a companion file is listed as its main entry’s
  const isCompanion = !!parseCompanionCollectionName(sourceCollectionName)?.parentName;

  return /** @type {{ sourceEntry: Entry, listedEntry: Entry }[]} */ (
    getEntriesByCollection(sourceCollectionName)
      .map((sourceEntry) => ({
        sourceEntry,
        listedEntry: isCompanion ? getMainEntry(sourceCollectionName, sourceEntry) : sourceEntry,
      }))
      .filter(
        ({ sourceEntry, listedEntry }) =>
          // A companion file without a main entry isn’t listed anywhere
          !!listedEntry &&
          // An entry never counts as a backlink to itself
          listedEntry.id !== target.id &&
          // An entry already found through another field is not listed again
          !seenEntryIds.has(listedEntry.id) &&
          // In a file/singleton collection, only the file holding the field can reference it
          (!sourceFileName || sourceEntry.slug === sourceFileName),
      )
  );
};

/**
 * Create a backlink.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.sourceCollection Collection holding the field.
 * @param {InternalCollectionFile} [args.sourceCollectionFile] Collection file holding the field.
 * @param {Entry} args.entry Entry to list.
 * @param {string} args.fieldLabel Label of the referencing field.
 * @returns {EntryBacklink} Backlink.
 */
const createBacklink = ({ sourceCollection, sourceCollectionFile, entry, fieldLabel }) => {
  const parentName = parseCompanionCollectionName(sourceCollection.name)?.parentName;

  const listedCollection = parentName
    ? /** @type {InternalEntryCollection} */ (getCollection(parentName))
    : sourceCollection;

  const fileName = sourceCollectionFile?.name;

  return {
    collectionName: listedCollection.name,
    collectionLabel: getCollectionLabel(listedCollection),
    fileName,
    fieldLabel,
    entry,
    // A collection file is listed by its label, as in the file list
    summary: getEntrySummary(listedCollection, entry, { fileName }),
  };
};

/**
 * Find all entries that reference the given target entry through Relation fields, including those
 * of the editor components in RichText and Markdown fields.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Target collection name.
 * @param {string} [args.fileName] Target file name, for file/singleton collections.
 * @param {Entry} args.entry Target entry.
 * @returns {EntryBacklink[]} Backlinks referencing the target entry. Each referencing entry appears
 * once, even if several of its fields point at the target. They’re sorted by summary within each
 * collection, and the collections keep the order they were found in.
 */
export const getBacklinks = ({ collectionName, fileName, entry }) => {
  /** @type {Set<string>} */
  const seenEntryIds = new Set();

  /**
   * Get the values that stand for the target in a Relation field.
   * @param {RelationField} fieldConfig Field configuration.
   * @param {InternalLocaleCode} locale Locale of the entry holding the field.
   * @returns {any[]} Values. A value shared with an entry of another collection may stand for that
   * one instead, so it’s left out.
   */
  const getTargetValues = (fieldConfig, locale) =>
    getOwnedValues({ fieldConfig, collectionName, fileName, entries: [entry], locale });

  const relationBacklinks = getReferencingRelationFields({ collectionName, fileName }).flatMap(
    ({ fieldConfig, sourceCollection, sourceCollectionFile, keyPath, valuePattern, multiple }) => {
      // Relation values can vary by the locale of the entry holding the field, e.g. when the
      // `value_field` template contains `{{locale}}`. Only the default locale is inspected here:
      // the panel lists entries, not individual locale files
      const locale = (sourceCollectionFile ?? sourceCollection)._i18n.defaultLocale;
      const targetValues = new Set(getTargetValues(fieldConfig, locale));

      if (!targetValues.size) {
        return [];
      }

      return getSourceEntries({
        sourceCollection,
        sourceCollectionFile,
        target: entry,
        seenEntryIds,
      })
        .map(({ sourceEntry, listedEntry }) => {
          const content = getEntryLocaleFile(sourceEntry, { locale })?.content;

          if (
            !content ||
            !getRelationValues({ content, keyPath, valuePattern, multiple }).some((value) =>
              targetValues.has(value),
            )
          ) {
            return undefined;
          }

          seenEntryIds.add(listedEntry.id);

          return createBacklink({
            sourceCollection,
            sourceCollectionFile,
            entry: listedEntry,
            fieldLabel: getFieldLabel({ config: fieldConfig }),
          });
        })
        .filter((backlink) => !!backlink);
    },
  );

  /**
   * Values standing for the target, as strings, per Relation field configuration and locale.
   * @type {Map<RelationField, Map<InternalLocaleCode, Set<string>>>}
   */
  const valueCache = new Map();

  const findReferences = createComponentReferenceScanner({
    target: { collectionName, fileName },
    /**
     * Check if a value of a component’s Relation field stands for the target.
     * @param {RelationField} fieldConfig Field configuration.
     * @param {string | number | boolean} value Value.
     * @param {InternalLocaleCode} locale Locale.
     * @returns {boolean} Result.
     */
    isReference: (fieldConfig, value, locale) => {
      const byLocale = getOrCreate(valueCache, fieldConfig, () => new Map());

      // The pattern of a component captures strings, while `value_field` can be a number
      return getOrCreate(
        byLocale,
        locale,
        () => new Set(getTargetValues(fieldConfig, locale).map(String)),
      ).has(String(value));
    },
  });

  /**
   * RichText fields of each collection or collection file.
   * @type {Map<string, ResolvedRichTextField[]>}
   */
  const richTextFields = new Map();

  getReferencingRichTextFields({ collectionName, fileName }).forEach((field) => {
    const key = `${field.sourceCollection.name}/${field.sourceCollectionFile?.name ?? ''}`;

    getOrCreate(richTextFields, key, () => []).push(field);
  });

  const componentBacklinks = [...richTextFields.values()].flatMap((fields) => {
    const [{ sourceCollection, sourceCollectionFile }] = fields;
    const locale = (sourceCollectionFile ?? sourceCollection)._i18n.defaultLocale;

    return getSourceEntries({
      sourceCollection,
      sourceCollectionFile,
      target: entry,
      seenEntryIds,
    })
      .map(({ sourceEntry, listedEntry }) => {
        const [reference] = findReferences({ entry: sourceEntry, fields, locale });

        if (!reference) {
          return undefined;
        }

        const { fieldConfig, steps, relationFieldConfig } = reference;

        seenEntryIds.add(listedEntry.id);

        return createBacklink({
          sourceCollection,
          sourceCollectionFile,
          entry: listedEntry,
          fieldLabel: [
            getFieldLabel({ config: fieldConfig }),
            /** @type {string} */ (steps[steps.length - 1].def.label),
            getFieldLabel({ config: relationFieldConfig }),
          ].join(' › '),
        });
      })
      .filter((backlink) => !!backlink);
  });

  const backlinks = [...relationBacklinks, ...componentBacklinks];
  // A collection can be found through several fields, so its entries aren’t necessarily next to
  // each other yet
  const collectionNames = [...new Set(backlinks.map((backlink) => backlink.collectionName))];

  return backlinks.sort(
    (a, b) =>
      collectionNames.indexOf(a.collectionName) - collectionNames.indexOf(b.collectionName) ||
      compare(a.summary, b.summary),
  );
};
