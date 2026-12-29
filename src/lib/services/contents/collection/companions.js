/**
 * Helpers for the companion files of entry collections, given with the `companion_files` option.
 * Each companion file is an internal entry collection of its own, whose entries are linked to the
 * main entries of the parent collection by slug. See `companion-names.js` for the internal names.
 */

import { allEntryFolders, findEntryByPaths } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { getCompanionFiles } from '$lib/services/contents/collection/companion-config';
import {
  getCompanionCollectionName,
  isCompanionCollectionName,
  parseCompanionCollectionName,
} from '$lib/services/contents/collection/companion-names';
import { findEntryBySlug } from '$lib/services/contents/collection/companion-slugs';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import { getEntryPaths } from '$lib/services/contents/entry/paths';

/**
 * @import {
 * CompanionFileInfo,
 * Entry,
 * InternalEntryCollection,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 */

/**
 * Get the companion files of a collection, in the order they are configured.
 * @param {string} collectionName Parent collection name.
 * @returns {CompanionFileInfo[]} Companion files. Empty for a collection without any, or one that
 * doesn’t exist.
 */
export const getCollectionCompanions = (collectionName) => {
  const parent = getCollection(collectionName);

  if (parent?._type !== 'entry') {
    return [];
  }

  return getCompanionFiles(parent).map(({ name, label }) => ({
    name,
    label: label || name,
    collectionName: getCompanionCollectionName(parent.name, name),
  }));
};

/**
 * Get the internal collection of a companion file.
 * @param {string} collectionName Parent collection name.
 * @param {string} companionName Companion file name.
 * @returns {InternalEntryCollection | undefined} Collection, or `undefined` if there is none.
 */
export const getCompanionCollection = (collectionName, companionName) =>
  /** @type {InternalEntryCollection | undefined} */ (
    getCollection(getCompanionCollectionName(collectionName, companionName))
  );

/**
 * Check whether an entry can have companion files. The index file of a collection has none, so its
 * editor shows no tab for them. A file at its slug is left without an entry, or a pull request
 * could publish the file unnoticed along with the index file.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Parent collection name.
 * @param {Entry} [args.entry] Main entry. Not needed if `isIndexFile` is given.
 * @param {boolean} [args.isIndexFile] Whether the entry is the index file, if that’s known already,
 * e.g. for one being created.
 * @returns {boolean} Result.
 */
export const canHaveCompanionFiles = ({ collectionName, entry, isIndexFile }) => {
  const collection = getCollection(collectionName);

  return (
    !!collection &&
    !(isIndexFile ?? isCollectionIndexFile(collection, /** @type {Entry} */ (entry)))
  );
};

/**
 * Get the main entry of a companion entry.
 * @param {string} companionCollectionName Internal name of the companion collection.
 * @param {Entry} companionEntry Companion entry.
 * @returns {Entry | undefined} Main entry, or `undefined` if there is none, in which case the
 * companion entry is not listed anywhere.
 */
export const getMainEntry = (companionCollectionName, companionEntry) => {
  const names = parseCompanionCollectionName(companionCollectionName);

  if (!names) {
    return undefined;
  }

  const entry = findEntryBySlug(
    getEntriesByCollection(names.parentName),
    companionEntry,
    getCollection(names.parentName)?._i18n.defaultLocale,
  );

  return entry && canHaveCompanionFiles({ collectionName: names.parentName, entry })
    ? entry
    : undefined;
};

/**
 * Check whether a companion entry can be that of the given main entry, having the same slug. The
 * slug is not enough where another published entry has it as well: with localized files, one with
 * another canonical slug is an entry of its own, whose slug can be that of an entry without a file
 * in the locale. The companion file only belongs to one of them. Otherwise, a pull request adding
 * such an entry could change the companion files of the other one unnoticed.
 * @param {string} companionCollectionName Internal name of the companion collection.
 * @param {Entry} companionEntry Companion entry.
 * @param {Entry | undefined} entry Published main entry, or `undefined` if it’s not published.
 * @returns {boolean} Result.
 */
export const isOwnCompanionEntry = (companionCollectionName, companionEntry, entry) => {
  const mainEntry = getMainEntry(companionCollectionName, companionEntry);

  if (!mainEntry || mainEntry === entry) {
    return true;
  }

  // The entry can be an earlier version of the published one
  const paths = new Set(entry ? getEntryPaths(entry) : []);

  return getEntryPaths(mainEntry).some((path) => paths.has(path));
};

/**
 * Get the companion entries of a main entry. For an unpublished entry, a file its pull request
 * touches is given as it stands there, and the others as they are on the configured branch.
 * @param {string} collectionName Parent collection name.
 * @param {Entry | UnpublishedEntry} entry Main entry.
 * @returns {(CompanionFileInfo & { entry: Entry | undefined })[]} Every companion file of the
 * collection, each with its entry, or `undefined` where the file doesn’t exist.
 */
export const getCompanionFileEntries = (collectionName, entry) => {
  const { workflow } = /** @type {Partial<UnpublishedEntry>} */ (entry);

  // The published files are named after the slug of the published version of the entry, which the
  // pull request may have changed
  const publishedEntry =
    (workflow && findEntryByPaths(getEntryPaths(entry, { includePrevious: true }))) || entry;

  const companions = getCollectionCompanions(collectionName);

  if (companions.length && !canHaveCompanionFiles({ collectionName, entry: publishedEntry })) {
    return companions.map((companion) => ({ ...companion, entry: undefined }));
  }

  return companions.map((companion) => {
    const version = workflow?.companionFiles?.find(({ name }) => name === companion.name);

    if (version) {
      return { ...companion, entry: version.entry };
    }

    const entries = getEntriesByCollection(companion.collectionName);
    const found = findEntryBySlug(entries, publishedEntry);
    /**
     * Check whether the given companion entry is that of the main entry.
     * @param {Entry} item Companion entry.
     * @returns {boolean} Result.
     */
    const isOwn = (item) => isOwnCompanionEntry(companion.collectionName, item, publishedEntry);

    return {
      ...companion,
      // Where another entry has the same slug, the first file found can be that of the other one
      entry:
        !found || isOwn(found)
          ? found
          : entries.find(
              (item) =>
                item.slug === publishedEntry.slug &&
                !!getMainEntry(companion.collectionName, item) &&
                isOwn(item),
            ),
    };
  });
};

/**
 * Get the companion entries of a collection that have no main entry. They aren’t listed anywhere,
 * but a new entry must not take their slug, or it would take over their files. An entry without
 * i18n is given in every locale of the parent collection, so it’s found whichever one is looked at.
 * @param {string} collectionName Parent collection name.
 * @returns {Entry[]} Entries.
 */
export const getOrphanedCompanionEntries = (collectionName) =>
  getCollectionCompanions(collectionName).flatMap((companion) => {
    const entries = getEntriesByCollection(companion.collectionName);

    if (!entries.length) {
      return [];
    }

    // There are companion files, so the collection is there
    const { allLocales } = /** @type {InternalEntryCollection} */ (getCollection(collectionName))
      ._i18n;

    return entries
      .filter((entry) => !getMainEntry(companion.collectionName, entry))
      .map((entry) => ({
        ...entry,
        locales: {
          ...Object.fromEntries(
            allLocales.map((locale) => [locale, Object.values(entry.locales)[0]]),
          ),
          ...entry.locales,
        },
      }));
  });

/**
 * Information about an entry that is a companion entry.
 * @typedef {object} CompanionEntryInfo
 * @property {InternalEntryCollection} collection Companion collection.
 * @property {string} parentName Parent collection name.
 * @property {Entry | undefined} mainEntry Main entry, if there is one.
 */

/**
 * Get information about an entry if it’s a companion entry, and only that: an entry that also
 * belongs to a listed collection is not one.
 * @param {Entry} entry Entry.
 * @returns {CompanionEntryInfo | undefined} Information, or `undefined` for any other entry.
 */
export const getCompanionEntryInfo = (entry) => {
  const collections = getAssociatedCollections(entry);

  if (!collections.length || collections.some(({ name }) => !parseCompanionCollectionName(name))) {
    return undefined;
  }

  const collection = /** @type {InternalEntryCollection} */ (collections[0]);

  const { parentName } = /** @type {{ parentName: string }} */ (
    parseCompanionCollectionName(collection.name)
  );

  return { collection, parentName, mainEntry: getMainEntry(collection.name, entry) };
};

/**
 * Replace the companion entries in a list with their main entries, without duplicates, so a list of
 * entries using something only holds entries that are listed. A companion entry without a main
 * entry is dropped.
 * @param {Entry[]} entries Entries.
 * @returns {Entry[]} Entries.
 */
export const resolveMainEntries = (entries) => {
  /** @type {Map<string, Entry>} */
  const map = new Map();

  entries.forEach((entry) => {
    const info = getCompanionEntryInfo(entry);
    const resolved = info ? info.mainEntry : entry;

    if (resolved) {
      map.set(resolved.id, resolved);
    }
  });

  return [...map.values()];
};

/**
 * Get the companion entries of the given main entries.
 * @param {string} collectionName Parent collection name.
 * @param {Entry[]} entries Main entries.
 * @returns {Entry[]} Companion entries that exist, without duplicates.
 */
export const getExistingCompanionFileEntries = (collectionName, entries) => [
  ...new Set(
    entries.flatMap((entry) =>
      getCompanionFileEntries(collectionName, entry).flatMap((companion) => companion.entry ?? []),
    ),
  ),
];

/**
 * Count the entries the files being written or removed belong to, as the user sees them: the files
 * of a companion go with their main entry rather than counting on their own.
 * @param {Entry[]} entries Main and companion entries.
 * @returns {number} Number of entries.
 */
export const countEntries = (entries) => {
  // Don’t look anything up unless the site has companion files at all
  if (
    !allEntryFolders.current.some(({ collectionName }) => isCompanionCollectionName(collectionName))
  ) {
    return entries.length;
  }

  const items = entries.map((entry) => ({ entry, info: getCompanionEntryInfo(entry) }));
  const mainItems = items.filter(({ info }) => !info);
  const mainIds = new Set(mainItems.map(({ entry }) => entry.id));

  const otherIds = new Set(
    items.flatMap(({ info }) => info?.mainEntry?.id ?? []).filter((id) => !mainIds.has(id)),
  );

  return mainItems.length + otherIds.size;
};
