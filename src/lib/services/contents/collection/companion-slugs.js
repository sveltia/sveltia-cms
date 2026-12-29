import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { Entry, InternalLocaleCode } from '$lib/types/private';
 */

/**
 * Cache for {@link findEntryBySlug}, keyed by the entry list, which `getEntriesByCollection()`
 * returns the same object for until the entries change. An entry is found by its slug in a locale,
 * or by its own slug, which several entries can have.
 * @type {WeakMap<Entry[], { own: Map<string, Entry[]>, localized: Map<string, Entry> }>}
 */
const slugMapCache = new WeakMap();

/**
 * Find the entry in a list that has the slug of the given one. The slugs of the same locale are
 * compared first, as with localized slugs, the slug of an entry in one locale can be that of
 * another entry in another locale. The entry’s own slug is only used where the two have no locale
 * in common, like a companion file without i18n, which has the `_default` locale, and its main
 * entry.
 * @param {Entry[]} entries Entries to search.
 * @param {Entry} entry Entry whose slugs are looked for.
 * @param {InternalLocaleCode} [defaultLocale] Default locale of the collection the entries are in.
 * Where two entries have the same slug of their own, one with a file in that locale comes first.
 * @returns {Entry | undefined} Entry.
 */
export const findEntryBySlug = (entries, entry, defaultLocale = '') => {
  const { own, localized } = getOrCreate(slugMapCache, entries, () => ({
    own: Map.groupBy(
      entries.toSorted(
        (a, b) => Number(defaultLocale in b.locales) - Number(defaultLocale in a.locales),
      ),
      ({ slug }) => slug,
    ),
    localized: new Map(
      // Where two entries share a slug, the first one is taken, as the last one set wins
      entries
        .toReversed()
        .flatMap((item) =>
          Object.entries(item.locales).map(([locale, { slug }]) => [`${locale}\n${slug}`, item]),
        ),
    ),
  }));

  const locales = Object.entries(entry.locales);

  return (
    locales.map(([locale, { slug }]) => localized.get(`${locale}\n${slug}`)).find(Boolean) ??
    own.get(entry.slug)?.find((item) => !locales.some(([locale]) => locale in item.locales))
  );
};
