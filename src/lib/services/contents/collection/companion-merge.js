import { generateUUID } from '@sveltia/utils/crypto';

import { allEntryFolders } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import {
  isCompanionCollectionName,
  parseCompanionCollectionName,
} from '$lib/services/contents/collection/companion-names';
import { findEntryBySlug } from '$lib/services/contents/collection/companion-slugs';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { Entry } from '$lib/types/private';
 */

/**
 * Split a companion entry with a file for each locale into an entry for each file. One kept from
 * before a refresh has been merged already, while its files can be those of other entries now.
 * @param {Entry} entry Companion entry.
 * @returns {Entry[]} Entries. The given one alone if it has a single file.
 */
const splitByFile = (entry) => {
  const locales = Object.entries(entry.locales);

  return new Set(locales.map(([, { path }]) => path)).size === 1
    ? [entry]
    : locales.map(([locale, localizedEntry], index) => ({
        ...entry,
        id: index ? generateUUID() : entry.id,
        slug: localizedEntry.slug,
        locales: { [locale]: localizedEntry },
      }));
};

/**
 * Merge the companion entries that are the files of one entry in different locales. Each localized
 * file is read as an entry of its own, because only the main entry tells which ones belong
 * together: with localized slugs, their paths differ by locale, and files in one folder can be
 * those of two entries. See `findEntryBySlug()` for how a file is linked to its main entry. A file
 * without one is left as it is.
 * @param {Entry[]} entries Entries, including the main entries the companion ones belong to.
 * @returns {Entry[]} Entries, with the merged companion entries taking the main entry’s slug.
 */
export const mergeLocalizedCompanionEntries = (entries) => {
  if (
    !allEntryFolders.current.some(({ collectionName }) => isCompanionCollectionName(collectionName))
  ) {
    return entries;
  }

  const items = entries.flatMap((entry) => {
    const collectionName = getEntryFoldersByPath(Object.values(entry.locales)[0].path)[0]
      ?.collectionName;

    return (isCompanionCollectionName(collectionName) ? splitByFile(entry) : [entry]).map(
      (item) => ({ entry: item, collectionName }),
    );
  });

  /** @type {Map<string | undefined, Entry[]>} */
  const entriesByCollection = new Map();

  items.forEach(({ entry, collectionName }) => {
    getOrCreate(entriesByCollection, collectionName, () => []).push(entry);
  });

  /** @type {Map<Entry, Map<string, number>>} */
  const positions = new Map();
  /** @type {Entry[]} */
  const merged = [];

  items.forEach(({ entry, collectionName }) => {
    const names = parseCompanionCollectionName(collectionName);

    const main = names
      ? findEntryBySlug(
          entriesByCollection.get(names.parentName) ?? [],
          entry,
          getCollection(names.parentName)?._i18n.defaultLocale,
        )
      : undefined;

    if (!main) {
      merged.push(entry);

      return;
    }

    const mainPositions = getOrCreate(positions, main, () => new Map());
    const position = mainPositions.get(/** @type {string} */ (collectionName));

    if (position === undefined) {
      mainPositions.set(/** @type {string} */ (collectionName), merged.length);
      merged.push(entry.slug === main.slug ? entry : { ...entry, slug: main.slug });
    } else {
      const previous = merged[position];

      merged[position] = { ...previous, locales: { ...previous.locales, ...entry.locales } };
    }
  });

  return merged;
};
