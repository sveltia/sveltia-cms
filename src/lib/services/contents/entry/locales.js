/**
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * LocalizedEntry,
 * } from '$lib/types/private';
 */

/**
 * Function returning the new content of a locale. The content of the entry it’s given is shared
 * with the store, so it has to return a copy rather than change it.
 * @callback EntryContentGetter
 * @param {{ locale: string, localizedEntry: LocalizedEntry }} args Arguments.
 * @returns {FlattenedEntryContent} New content.
 */

/**
 * Replace the content of every locale of an entry that has content. A locale that was disabled only
 * carries the path of its file, and is left as is.
 * @param {Entry} entry Entry.
 * @param {EntryContentGetter} getContent Function returning the new content.
 * @returns {Entry} Copy of the entry with the new content.
 */
export const mapEntryContent = (entry, getContent) => ({
  ...entry,
  locales: Object.fromEntries(
    Object.entries(entry.locales).map(([locale, localizedEntry]) => [
      locale,
      localizedEntry.content
        ? { ...localizedEntry, content: getContent({ locale, localizedEntry }) }
        : localizedEntry,
    ]),
  ),
});

/**
 * Get the content of an entry in the given locale, falling back to the collection’s default locale,
 * then `_default`, which holds the content of an entry without i18n support.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry.
 * @param {InternalLocaleCode} args.locale Locale to look for first.
 * @param {InternalLocaleCode} [args.defaultLocale] Default locale of the entry’s collection.
 * @returns {FlattenedEntryContent | undefined} Content, or `undefined` if the entry has none of the
 * locales. The first locale found is used even if it has no content.
 */
export const getFallbackContent = ({ entry: { locales }, locale, defaultLocale }) =>
  (locales[locale] ?? (defaultLocale ? locales[defaultLocale] : undefined) ?? locales._default)
    ?.content;
