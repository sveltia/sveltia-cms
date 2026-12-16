import { locale as appLocale } from '@sveltia/i18n';

import { allEntries } from '$lib/services/contents';
import { getValidCollections } from '$lib/services/contents/collection';
import { getListedCollections } from '$lib/services/contents/collection/entries';
import { getIdentifierFieldName } from '$lib/services/contents/collection/identifier';
import { getEntryCollectionContexts } from '$lib/services/contents/entry/contexts';
import { getEntryDisplayLocale } from '$lib/services/contents/entry/paths';
import { getSitePath } from '$lib/services/contents/entry/site-path';
import { getEntrySummary, getEntrySummaryFromContent } from '$lib/services/contents/entry/summary';
import { normalize, tokenize } from '$lib/services/search/util';
import { getOrCreate, memoizeOnSource } from '$lib/services/utils/cache';

/**
 * @import { LinkSuggestion } from '@sveltia/ui';
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * Page on the site an entry is published at, with its title and path normalized to be searched.
 * @typedef {LinkSuggestion & { normalizedLabel: string, normalizedURL: string }} LinkedPage
 */

/**
 * Maximum number of suggestions listed at once. The user narrows them down by typing.
 */
export const MAX_LINK_SUGGESTIONS = 50;

/**
 * Check if any collection, collection file or singleton has the `preview_path` option, which tells
 * the CMS where an entry is on the site. Without it, there are no pages to suggest.
 * @param {CmsConfig | undefined} config CMS configuration.
 * @returns {boolean} Result.
 */
export const hasLinkablePages = (config) =>
  [
    ...getValidCollections({ collections: config?.collections ?? [], visible: true }).flatMap(
      (collection) => ('files' in collection ? collection.files : [collection]),
    ),
    ...(config?.singletons ?? []),
  ].some((item) => 'preview_path' in item && !!item.preview_path);

/**
 * Get the page of an entry in the given collection.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry.
 * @param {InternalCollection} args.collection Collection.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @param {boolean} args.isIndexFile Whether the entry is the collection’s index file.
 * @param {InternalLocaleCode} args.locale Locale of the content the page is linked from. If the
 * entry isn’t available in the locale, the page in its default locale is used.
 * @returns {LinkSuggestion | undefined} Page, or `undefined` if its path cannot be determined,
 * typically because the `preview_path` option is not defined.
 */
const getLinkedPage = ({ entry, collection, collectionFile, isIndexFile, locale }) => {
  const { defaultLocale } = (collectionFile ?? collection)._i18n;

  const entryLocale = Object.hasOwn(entry.locales, locale)
    ? locale
    : getEntryDisplayLocale(entry.locales, defaultLocale);

  const { slug, path, content } = entry.locales[entryLocale];
  const defaultContent = entry.locales[defaultLocale]?.content;

  const url = getSitePath({
    collection,
    collectionFile,
    locale: entryLocale,
    slug,
    path,
    content,
    defaultContent,
    isIndexFile,
  });

  if (url === undefined) {
    return undefined;
  }

  const identifierField = getIdentifierFieldName(
    collection._type === 'entry' ? collection : undefined,
  );

  /**
   * Check if the given content has a title field with a value, rather than only a heading.
   * @param {FlattenedEntryContent} [c] Content.
   * @returns {boolean} Result.
   */
  const hasTitle = (c) =>
    !!c && !!getEntrySummaryFromContent(c, { identifierField, useBody: false });

  // A title that isn’t translated is only stored in the default locale
  const useDefaultTitle = !hasTitle(content) && hasTitle(defaultContent);

  return {
    // The `summary` template is for telling entries apart in a list, with a date and so on, while
    // the label can end up as the link text, so only the title is used
    label: getEntrySummary(collection, entry, {
      locale: useDefaultTitle ? defaultLocale : entryLocale,
      fileName: collectionFile?.name,
      useIndexFileLabel: false,
    }),
    // A space, which can come from a field value, ends the link destination in Markdown
    url: url.replace(/\s/g, encodeURIComponent),
  };
};

/**
 * Get the pages of all the entries that have one, sorted by title.
 * @param {Entry[]} entries Entries.
 * @param {InternalLocaleCode} locale Locale of the content the pages are linked from.
 * @returns {LinkedPage[]} Pages, without duplicates: an entry can be listed in two collections.
 */
const collectLinkedPages = (entries, locale) => {
  const pages = entries.flatMap((entry) =>
    getEntryCollectionContexts(entry, getListedCollections(entry))
      .map((context) => getLinkedPage({ entry, locale, ...context }))
      .toArray(),
  );

  const uniquePages = new Map(
    pages.filter((page) => !!page).map((page) => [`${page.url}\n${page.label}`, page]),
  );

  const { compare } = new Intl.Collator(undefined, { numeric: true });

  return [...uniquePages.values()]
    .sort((a, b) => compare(a.label, b.label))
    .map(({ label, url }) => ({
      label,
      url,
      normalizedLabel: normalize(label),
      normalizedURL: normalize(url),
    }));
};

/**
 * Get the cache of the pages by content and app locale, dropped whenever the entries change. The
 * suggestions are looked up on each keystroke, and the paths and titles of all the entries take a
 * while to fill. The app locale counts as an untitled index file goes by its localized label.
 */
const getLinkedPageCache = memoizeOnSource(
  () => allEntries.current,
  () => /** @type {Map<string, LinkedPage[]>} */ (new Map()),
);

/**
 * Get the pages of the site to suggest while the user enters the URL of a link in the rich text
 * editor: those of the published entries in the collections with the `preview_path` option. A page
 * matches when its title and path have all the words typed, and one whose title starts with them
 * comes first, then one with all of them in the title.
 * @param {object} args Arguments.
 * @param {string} args.query What the user has typed. The first pages are returned if empty.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @returns {LinkSuggestion[]} Suggestions, {@link MAX_LINK_SUGGESTIONS} at most.
 * @see https://github.com/sveltia/sveltia-cms/issues/1242
 */
export const getLinkSuggestions = ({ query, locale }) => {
  const tokens = tokenize(query);
  const normalizedQuery = normalize(query);

  const pages = getOrCreate(getLinkedPageCache(), `${locale}\n${appLocale.current}`, () =>
    collectLinkedPages(allEntries.current, locale),
  );

  /** @type {LinkSuggestion[][]} */
  const groups = [[], [], []];

  pages.forEach(({ label, url, normalizedLabel, normalizedURL }) => {
    if (normalizedLabel.startsWith(normalizedQuery)) {
      groups[0].push({ label, url });
    } else if (tokens.every((token) => normalizedLabel.includes(token))) {
      groups[1].push({ label, url });
    } else if (
      tokens.every((token) => normalizedLabel.includes(token) || normalizedURL.includes(token))
    ) {
      groups[2].push({ label, url });
    }
  });

  return groups.flat().slice(0, MAX_LINK_SUGGESTIONS);
};
