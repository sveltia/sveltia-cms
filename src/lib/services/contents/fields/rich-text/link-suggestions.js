import { locale as appLocale } from '@sveltia/i18n';

import { allEntries } from '$lib/services/contents';
import { getValidCollections } from '$lib/services/contents/collection';
import { getListedCollections } from '$lib/services/contents/collection/entries';
import { getIdentifierFieldName } from '$lib/services/contents/collection/identifier';
import { getEntryCollectionContexts } from '$lib/services/contents/entry/contexts';
import { getEntryDisplayLocale } from '$lib/services/contents/entry/paths';
import { getLinkPath } from '$lib/services/contents/entry/site-path';
import { getEntrySummary, getEntrySummaryFromContent } from '$lib/services/contents/entry/summary';
import { normalize, tokenize } from '$lib/services/search/util';
import { getOrCreate, memoizeOnSource } from '$lib/services/utils/cache';
import { encodeFilePath, getRelativePath } from '$lib/services/utils/file';

/**
 * @import { LinkSuggestion } from '@sveltia/ui';
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { CmsConfig, RichTextLinkFormat } from '$lib/types/public';
 */

/**
 * Page on the site an entry is published at.
 * @typedef {object} PageInfo
 * @property {string} label Title.
 * @property {string} [url] Path on the site. `undefined` if it can’t be filled, which only happens
 * with a `filePath`.
 * @property {string} [filePath] Path of the source file in the repository, if it’s to be linked to
 * rather than the page on the site.
 */

/**
 * Page with its title and paths normalized to be searched.
 * @typedef {PageInfo & { normalizedLabel: string, normalizedPaths: string }} LinkedPage
 */

/**
 * File extensions that a static site generator builds a page from, so a link to the file can be
 * turned into one to the page. Any other file, like a YAML one, is data.
 */
const PAGE_FILE_REGEX = /\.(?:md|markdown|mdx|mdoc|html?)$/i;

/**
 * Maximum number of suggestions listed at once. The user narrows them down by typing.
 */
export const MAX_LINK_SUGGESTIONS = 50;

/**
 * Check if any collection, collection file or singleton has the `link_path` or `preview_path`
 * option, which tells the CMS where an entry is on the site. Without it, there are no pages to
 * suggest.
 * @param {CmsConfig | undefined} config CMS configuration.
 * @returns {boolean} Result.
 */
export const hasLinkablePages = (config) =>
  [
    ...getValidCollections({ collections: config?.collections ?? [], visible: true }).flatMap(
      (collection) =>
        /** @type {object[]} */ ('files' in collection ? collection.files : [collection]),
    ),
    ...(config?.singletons ?? []),
  ].some(
    (item) =>
      ('link_path' in item && !!item.link_path) || ('preview_path' in item && !!item.preview_path),
  );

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
 * @param {RichTextLinkFormat} args.format What the links are made of.
 * @returns {PageInfo | undefined} Page, or `undefined` if it has no path to link to, typically
 * because the `preview_path` option is not defined.
 */
const getLinkedPage = ({ entry, collection, collectionFile, isIndexFile, locale, format }) => {
  const config = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);
  const { defaultLocale } = config._i18n;

  const entryLocale = /** @type {InternalLocaleCode} */ (
    Object.hasOwn(entry.locales, locale)
      ? locale
      : getEntryDisplayLocale(entry.locales, defaultLocale)
  );

  const { slug, path, content } = entry.locales[entryLocale];
  const defaultContent = entry.locales[defaultLocale]?.content;

  const url = getLinkPath({
    collection,
    collectionFile,
    locale: entryLocale,
    slug,
    path,
    content,
    defaultContent,
    isIndexFile,
  });

  // With the `link_path` or `preview_path` option, the entry is a page even if its path can’t be
  // filled
  const filePath =
    format === 'file' && (config.link_path || config.preview_path) && PAGE_FILE_REGEX.test(path)
      ? path
      : undefined;

  if (url === undefined && filePath === undefined) {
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
    url: url?.replace(/\s/g, encodeURIComponent),
    filePath,
  };
};

/**
 * Get the pages of all the entries that have one, sorted by title.
 * @param {Entry[]} entries Entries.
 * @param {InternalLocaleCode} locale Locale of the content the pages are linked from.
 * @param {RichTextLinkFormat} format What the links are made of.
 * @returns {LinkedPage[]} Pages, without duplicates: an entry can be listed in two collections.
 */
const collectLinkedPages = (entries, locale, format) => {
  const pages = entries.flatMap((entry) =>
    getEntryCollectionContexts(entry, getListedCollections(entry))
      .map((context) => getLinkedPage({ entry, locale, format, ...context }))
      .toArray(),
  );

  const uniquePages = new Map(
    pages
      .filter((page) => !!page)
      .map((page) => [`${page.filePath ?? page.url}\n${page.label}`, page]),
  );

  const { compare } = new Intl.Collator(undefined, { numeric: true });

  return [...uniquePages.values()]
    .sort((a, b) => compare(a.label, b.label))
    .map((page) => ({
      ...page,
      normalizedLabel: normalize(page.label),
      normalizedPaths: normalize([page.url, page.filePath].filter(Boolean).join('\n')),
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
 *
 * With the `file` format, an entry whose file a page is built from is linked to by its file path
 * relative to the file being edited, and any other one by its path on the site. All of them are
 * linked to by their paths on the site if the file being edited isn’t one a page is built from, as
 * the generator wouldn’t turn a relative link in a data file into a URL.
 * @param {object} args Arguments.
 * @param {string} args.query What the user has typed. The first pages are returned if empty.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {RichTextLinkFormat} [args.format] What the links are made of.
 * @param {string} [args.sourcePath] Path of the file being edited. The `file` format only applies
 * with it.
 * @returns {LinkSuggestion[]} Suggestions, {@link MAX_LINK_SUGGESTIONS} at most.
 * @see https://github.com/sveltia/sveltia-cms/issues/1242
 */
export const getLinkSuggestions = ({ query, locale, format = 'url', sourcePath }) => {
  const linkFiles = format === 'file' && !!sourcePath && PAGE_FILE_REGEX.test(sourcePath);
  const linkFormat = linkFiles ? 'file' : 'url';
  const tokens = tokenize(query);
  const normalizedQuery = normalize(query);

  const pages = getOrCreate(
    getLinkedPageCache(),
    `${linkFormat}\n${locale}\n${appLocale.current}`,
    () => collectLinkedPages(allEntries.current, locale, linkFormat),
  );

  /** @type {LinkedPage[][]} */
  const groups = [[], [], []];

  pages.forEach((page) => {
    const { normalizedLabel, normalizedPaths } = page;

    if (normalizedLabel.startsWith(normalizedQuery)) {
      groups[0].push(page);
    } else if (tokens.every((token) => normalizedLabel.includes(token))) {
      groups[1].push(page);
    } else if (
      tokens.every((token) => normalizedLabel.includes(token) || normalizedPaths.includes(token))
    ) {
      groups[2].push(page);
    }
  });

  // Relative paths depend on the file being edited, so they’re worked out for the listed pages only
  return groups
    .flat()
    .slice(0, MAX_LINK_SUGGESTIONS)
    .map(({ label, url, filePath }) => ({
      label,
      // A page without a file path has a URL, as has every page in the `url` format
      url: filePath
        ? encodeFilePath(getRelativePath(/** @type {string} */ (sourcePath), filePath))
        : /** @type {string} */ (url),
    }));
};
