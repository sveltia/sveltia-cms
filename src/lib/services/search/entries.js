import { allEntries } from '$lib/services/contents';
import { isHiddenSingleton } from '$lib/services/contents/collection/admin-singletons';
import { isCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { getCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import { getListedCollections } from '$lib/services/contents/collection/entries';
import { getCollectionFilesByEntry } from '$lib/services/contents/collection/files';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { searchTerms } from '$lib/services/search';
import { getSearchFields } from '$lib/services/search/fields';
import { selectedSearchScopeOption } from '$lib/services/search/scope';
import { getNormalizedValueCache, hasMatch, normalize } from '$lib/services/search/util';
import { createDerivedState } from '$lib/services/utils/state.svelte';
import { mergeUnpublishedEntries, unpublishedEntries } from '$lib/services/workflow';

/**
 * @import {
 * Entry,
 * EntrySearchResult,
 * InternalCollection,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 * @import { SearchFields } from '$lib/services/search/fields';
 * @import { NormalizedValueCache } from '$lib/services/search/util';
 */

/**
 * Match the values of an entry’s content against the search terms.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry.
 * @param {string} args.terms Search terms.
 * @param {NormalizedValueCache} args.valueCache Cache for the entry’s values.
 * @param {(keyPath: FieldKeyPath) => boolean} [args.isSearched] Whether the value at a key path is
 * searched. Every value is searched if omitted.
 * @returns {{ count: number, locale?: InternalLocaleCode, keyPath?: FieldKeyPath }} Number of
 * matching values, and where the first one is.
 */
const scanContent = ({ entry, terms, valueCache, isSearched = undefined }) => {
  let count = 0;
  /** @type {InternalLocaleCode | undefined} */
  let locale = undefined;
  /** @type {FieldKeyPath | undefined} */
  let keyPath = undefined;

  Object.entries(entry.locales).forEach(([_locale, { content }]) => {
    Object.entries(content).forEach(([_keyPath, value]) => {
      if (
        (isSearched && !isSearched(_keyPath)) ||
        !((typeof value === 'string' && !!value) || typeof value === 'number') ||
        !hasMatch({ value: String(value), terms, normalizedValueCache: valueCache })
      ) {
        return;
      }

      count += 1;

      // Store the locale and key path of the first match
      if (!locale) {
        locale = _locale;
        keyPath = _keyPath;
      }
    });
  });

  return { count, locale, keyPath };
};

/**
 * Check whether a collection lists an entry only as files hidden from the user, that is, singletons
 * with the `admin` option.
 * @param {InternalCollection} collection Collection.
 * @param {Entry} entry Entry.
 * @returns {boolean} Result.
 */
const isHiddenIn = (collection, entry) => {
  if (collection.name !== SINGLETONS_COLLECTION_NAME) {
    return false;
  }

  const files = getCollectionFilesByEntry(collection, entry);

  return !!files.length && files.every((file) => isHiddenSingleton(collection.name, file));
};

/**
 * Where an entry matches the search terms in a collection, and how well.
 * @typedef {object} ScanResult
 * @property {number} points Points scored. 0 if nothing matches.
 * @property {InternalLocaleCode} [locale] First matching locale, if a field value matches.
 * @property {FieldKeyPath} [keyPath] First matching key path, if a field value matches.
 */

/**
 * Check if an entry’s summary matches the search terms. Match the plain-text summary, as a user
 * sees it, rather than the HTML rendered from Markdown, which would match tag names like `strong`
 * and character references like `&lt;`.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {Entry} args.entry Entry.
 * @param {string} args.terms Search terms.
 * @param {NormalizedValueCache} args.valueCache Cache for the entry’s values.
 * @returns {boolean} Result.
 */
const matchesSummary = ({ collection, entry, terms, valueCache }) =>
  hasMatch({
    value: getEntrySummary(collection, entry, { useTemplate: true }),
    terms,
    normalizedValueCache: valueCache,
  });

/**
 * Search through a whole entry, for the collections without the `search_fields` option.
 * @param {object} args Arguments.
 * @param {InternalCollection[]} args.collections Those collections. At least one.
 * @param {Entry} args.entry Entry.
 * @param {string} args.terms Search terms.
 * @param {NormalizedValueCache} args.valueCache Cache for the entry’s values.
 * @param {NormalizedValueCache} [args.normalizedValueCache] Cache shared within one search.
 * @param {boolean} args.matchLabels Whether to match the collection labels too.
 * @returns {ScanResult} Result.
 */
const scanWholeEntry = ({
  collections,
  entry,
  terms,
  valueCache,
  normalizedValueCache = undefined,
  matchLabels,
}) => {
  const { count, locale, keyPath } = scanContent({ entry, terms, valueCache });
  // Count the number of matches, weighting the collection name and title
  let points = count;

  // A match in a companion file leads to the main entry, without a locale or field to open
  collections.forEach((collection) => {
    getCompanionFileEntries(collection.name, entry).forEach(({ entry: companionEntry }) => {
      if (companionEntry) {
        points += scanContent({
          entry: companionEntry,
          terms,
          valueCache: getNormalizedValueCache(companionEntry),
        }).count;
      }
    });
  });

  collections.forEach((collection) => {
    // Check if the collection label or name matches
    if (
      matchLabels &&
      hasMatch({ value: collection.label || collection.name, terms, normalizedValueCache })
    ) {
      points += 10;
    }

    // Check if the file labels or names match
    points += getCollectionFilesByEntry(collection, entry).filter((file) =>
      hasMatch({ value: file.label || file.name, terms, normalizedValueCache }),
    ).length;
  });

  if (matchesSummary({ collection: collections[0], entry, terms, valueCache })) {
    points += 10;
  }

  return { points, locale, keyPath };
};

/**
 * Search only what a collection’s `search_fields` option lists.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {SearchFields} args.searchFields What to search.
 * @param {Entry} args.entry Entry.
 * @param {string} args.terms Search terms.
 * @param {NormalizedValueCache} args.valueCache Cache for the entry’s values.
 * @returns {ScanResult} Result.
 */
const scanListedFields = ({ collection, searchFields, entry, terms, valueCache }) => {
  const { count, locale, keyPath } = scanContent({
    entry,
    terms,
    valueCache,
    isSearched: searchFields.matchesKeyPath,
  });

  let points = count;

  if (searchFields.summary && matchesSummary({ collection, entry, terms, valueCache })) {
    points += 10;
  }

  if (
    searchFields.slug &&
    [entry, ...Object.values(entry.locales)].some(({ slug }) =>
      hasMatch({ value: slug, terms, normalizedValueCache: valueCache }),
    )
  ) {
    points += 1;
  }

  return { points, locale, keyPath };
};

/**
 * Scan an entry for matches against the search terms. Collections with the `search_fields` option
 * are matched one by one against the fields they list, while the others share the result of a
 * search through the whole entry.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry to scan.
 * @param {string} args.terms Search terms.
 * @param {NormalizedValueCache} [args.normalizedValueCache] Normalized value cache shared within
 * one search, for values that many entries have in common, such as collection labels.
 * @param {string} [args.collectionName] Only collection to search, if any.
 * @returns {EntrySearchResult} Single search result.
 */
export const scanEntry = ({
  entry,
  terms,
  normalizedValueCache = undefined,
  collectionName = undefined,
}) => {
  // An entry that every associated collection filters out can’t be opened — the content editor
  // would show “Entry not found” — so it must not be listed as a result at all
  const collections = getListedCollections(entry)
    // A companion file is never a result of its own
    .filter(({ name }) => !isCompanionCollectionName(name))
    .filter(({ name }) => !collectionName || name === collectionName)
    .filter((collection) => !isHiddenIn(collection, entry))
    .map((collection) => ({ collection, searchFields: getSearchFields(collection, entry) }));

  // The entry’s own values are normalized once and kept for later searches, as long as the entry
  // object is around
  const valueCache = getNormalizedValueCache(entry);
  const unlimited = collections.filter(({ searchFields }) => !searchFields);

  const wholeResult = unlimited.length
    ? scanWholeEntry({
        collections: unlimited.map(({ collection }) => collection),
        entry,
        terms,
        valueCache,
        normalizedValueCache,
        // Not when searching a collection alone, where its label would list every entry
        matchLabels: !collectionName,
      })
    : undefined;

  const found = collections
    .map(({ collection, searchFields }) => ({
      collection,
      .../** @type {ScanResult} */ (
        searchFields
          ? scanListedFields({ collection, searchFields, entry, terms, valueCache })
          : wholeResult
      ),
    }))
    .filter(({ points }) => points > 0);

  return {
    id: entry.id,
    entry,
    // The entry is listed once, so it ranks by its best match
    points: Math.max(0, ...found.map(({ points }) => points)),
    matches: found.map(({ collection, locale, keyPath }) => ({ collection, locale, keyPath })),
  };
};

/**
 * Search entries based on the given search terms.
 * @param {object} args Arguments.
 * @param {Entry[]} args.entries All entries to search in.
 * @param {string} args.terms Search terms.
 * @param {string} [args.collectionName] Only collection to search, if any.
 * @returns {EntrySearchResult[]} Search results sorted by relevance.
 */
export const searchEntries = ({ entries, terms, collectionName = undefined }) => {
  terms = normalize(terms);

  if (!entries.length || !terms) {
    return [];
  }

  /** @type {NormalizedValueCache} */
  const normalizedValueCache = new Map();

  return entries
    .map((entry) => scanEntry({ entry, terms, normalizedValueCache, collectionName }))
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points);
};

/**
 * Hold entry search results for the current search terms. `getEntrySummary()` may return a
 * localized label, and it reads the current app locale, so the results are also recomputed when the
 * locale changes.
 * @type {{ readonly current: EntrySearchResult[] }}
 * @todo Search relation fields.
 */
export const entrySearchResults = createDerivedState(() =>
  searchEntries({
    entries: mergeUnpublishedEntries(allEntries.current, unpublishedEntries.current),
    terms: searchTerms.current,
    collectionName: selectedSearchScopeOption.current?.scope.collectionName,
  }),
);
