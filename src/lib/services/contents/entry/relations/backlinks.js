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
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getOwnedValues } from '$lib/services/contents/fields/relation/helpers/ownership';
import { getFieldLabel } from '$lib/services/contents/i18n/options';

/**
 * @import { Entry, EntryBacklink, InternalEntryCollection } from '$lib/types/private';
 */

/**
 * Find all entries that reference the given target entry through Relation fields.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Target collection name.
 * @param {string} [args.fileName] Target file name, for file/singleton collections.
 * @param {Entry} args.entry Target entry.
 * @returns {EntryBacklink[]} Backlinks referencing the target entry. Each referencing entry appears
 * once, even if several of its Relation fields point at the target. They’re sorted by summary
 * within each collection, and the collections keep the order they were found in.
 */
export const getBacklinks = ({ collectionName, fileName, entry }) => {
  /** @type {Set<string>} */
  const seenEntryIds = new Set();

  const backlinks = getReferencingRelationFields({ collectionName, fileName }).flatMap(
    ({ fieldConfig, sourceCollection, sourceCollectionFile, keyPath, valuePattern, multiple }) => {
      // Relation values can vary by the locale of the entry holding the field, e.g. when the
      // `value_field` template contains `{{locale}}`. Only the default locale is inspected here:
      // the panel lists entries, not individual locale files
      const locale = (sourceCollectionFile ?? sourceCollection)._i18n.defaultLocale;

      // A value shared with an entry of another collection may stand for that one instead
      const targetValues = new Set(
        getOwnedValues({ fieldConfig, collectionName, fileName, entries: [entry], locale }),
      );

      if (!targetValues.size) {
        return [];
      }

      const sourceCollectionName = sourceCollection.name;
      const sourceFileName = sourceCollectionFile?.name;
      // A field in a companion file is listed as its main entry’s
      const parentName = parseCompanionCollectionName(sourceCollectionName)?.parentName;

      const listedCollection = parentName
        ? /** @type {InternalEntryCollection} */ (getCollection(parentName))
        : sourceCollection;

      return getEntriesByCollection(sourceCollectionName)
        .map((sourceEntry) => ({
          sourceEntry,
          listedEntry: parentName ? getMainEntry(sourceCollectionName, sourceEntry) : sourceEntry,
        }))
        .filter(
          ({ sourceEntry, listedEntry }) =>
            // A companion file without a main entry isn’t listed anywhere
            !!listedEntry &&
            // An entry never counts as a backlink to itself
            listedEntry.id !== entry.id &&
            // An entry already found through another Relation field is not listed again
            !seenEntryIds.has(listedEntry.id) &&
            // In a file/singleton collection, only the file holding the field can reference it
            (!sourceFileName || sourceEntry.slug === sourceFileName),
        )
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

          const mainEntry = /** @type {Entry} */ (listedEntry);

          seenEntryIds.add(mainEntry.id);

          return /** @type {EntryBacklink} */ ({
            collectionName: listedCollection.name,
            collectionLabel: getCollectionLabel(listedCollection),
            fileName: sourceFileName,
            fieldLabel: getFieldLabel({ config: fieldConfig }),
            entry: mainEntry,
            // A collection file is listed by its label, as in the file list
            summary: getEntrySummary(listedCollection, mainEntry, { fileName: sourceFileName }),
          });
        })
        .filter((backlink) => !!backlink);
    },
  );

  // A collection can be found through several Relation fields, so its entries aren’t necessarily
  // next to each other yet
  const collectionNames = [...new Set(backlinks.map((backlink) => backlink.collectionName))];

  return backlinks.sort(
    (a, b) =>
      collectionNames.indexOf(a.collectionName) - collectionNames.indexOf(b.collectionName) ||
      compare(a.summary, b.summary),
  );
};
