/**
 * Work out how the URLs of pages change when their entries do, to update the links to them.
 */

import { allEntries } from '$lib/services/contents';
import { isCompanionCollection } from '$lib/services/contents/collection/companion-config';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import { getEntryCollectionContexts } from '$lib/services/contents/entry/contexts';
import { getEntryDisplayLocale } from '$lib/services/contents/entry/paths';
import { hasRandomTemplateTag } from '$lib/services/contents/entry/redirects';
import {
  getLinkPath,
  getSitePath,
  normalizeSitePath,
} from '$lib/services/contents/entry/site-path';
import { getOrCreate, memoizeOnSource } from '$lib/services/utils/cache';

/**
 * @import { Entry, InternalEntryCollection, InternalLocaleCode } from '$lib/types/private';
 * @import { EntryCollectionContext } from '$lib/services/contents/entry/contexts';
 * @import { Relocation } from '$lib/services/contents/entry/links/relocations';
 */

/**
 * Regular expression to match a URL that isn’t a path on the site, or may not be: one with a scheme
 * or a host, or a character that a browser reads as a slash or not at all.
 */
// eslint-disable-next-line no-control-regex
const NON_PATH_REGEX = /^\s*(?:[a-z][a-z\d+.-]*:|\/\/)|[\\\x00-\x1f\x7f]/i;

/**
 * Get the key a path or the URL of a link is compared by, which is the same whether it’s
 * percent-encoded or not, and with or without a trailing slash.
 * @param {string} url Path or URL.
 * @returns {string} Key. An empty string for an empty URL, which stands for the current page.
 */
export const getLinkKey = (url) => {
  let decoded = url;

  try {
    decoded = decodeURI(url);
  } catch {
    // Not encoded, with a percent sign in it
  }

  const path = normalizeSitePath(decoded);

  return path.replace(/\/+$/, '') || path.slice(0, 1);
};

/**
 * Get the places an entry is configured in, without the collections it’s filtered out of.
 * @param {Entry} entry Entry.
 * @returns {EntryCollectionContext[]} Collections and collection files.
 */
export const getLinkContexts = (entry) => [
  ...getEntryCollectionContexts(
    entry,
    getAssociatedCollections(entry).filter((collection) =>
      matchesCollectionFilter(collection, entry),
    ),
  ),
];

/**
 * Get the functions giving the paths a page can be linked by: the one the editor suggests, which is
 * filled from the `link_path` option, and the path on the site from the `preview_path` option. A
 * template with a random tag gives a new path each time, so it’s left out.
 * @param {EntryCollectionContext} context Collection and collection file of the entry.
 * @returns {(typeof getSitePath)[]} Functions.
 */
const getPathGetters = ({ collection, collectionFile }) => {
  // A companion file is never a page of its own
  if (isCompanionCollection(collection)) {
    return [];
  }

  const { link_path: linkPath, preview_path: previewPath } =
    collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  return [
    ...(linkPath && !hasRandomTemplateTag(linkPath) ? [getLinkPath] : []),
    ...(previewPath && !hasRandomTemplateTag(previewPath) ? [getSitePath] : []),
  ];
};

/**
 * Fill a path of an entry in a locale.
 * @param {object} args Arguments.
 * @param {typeof getSitePath} args.getPath Function giving the path.
 * @param {EntryCollectionContext} args.context Collection and collection file of the entry.
 * @param {Entry} args.entry Entry.
 * @param {InternalLocaleCode} args.locale Locale.
 * @returns {string | undefined} Path, or `undefined` if it can’t be worked out.
 */
const fillPath = ({ getPath, context, entry: { locales }, locale }) => {
  const { collection, collectionFile } = context;
  const { slug, path, content } = locales[locale] ?? {};
  const { defaultLocale } = (collectionFile ?? collection)._i18n;

  return getPath({
    ...context,
    locale,
    slug,
    path,
    content,
    defaultContent: locales[defaultLocale]?.content,
  });
};

/**
 * Check whether links can go from one path to another. A path is filled with the values of an
 * entry, and must not turn a link in another entry into one to another site, or a script, so both
 * have to be a path on the site.
 * @param {string} oldPath Old path.
 * @param {string} newPath New path.
 * @returns {boolean} Result.
 */
const isReplaceable = (oldPath, newPath) =>
  ![oldPath, newPath].some((path) => NON_PATH_REGEX.test(path));

/**
 * Get the IDs of the published entries by the keys of the paths they can be linked by.
 */
const getPageOwners = memoizeOnSource(
  () => allEntries.current,
  (entries) => {
    /** @type {Map<string, Set<string>>} */
    const owners = new Map();

    entries.forEach((entry) => {
      getLinkContexts(entry).forEach((context) => {
        getPathGetters(context).forEach((getPath) => {
          Object.keys(entry.locales).forEach((locale) => {
            const path = fillPath({ getPath, context, entry, locale });

            if (path !== undefined) {
              getOrCreate(owners, getLinkKey(path), () => new Set()).add(entry.id);
            }
          });
        });
      });
    });

    return owners;
  },
);

/**
 * URL of a page that changes in at least one locale.
 * @typedef {object} PageChange
 * @property {string} id ID of the entry.
 * @property {InternalLocaleCode} displayLocale Locale a link leads to from content in a locale the
 * entry doesn’t have.
 * @property {Map<InternalLocaleCode, string>} paths New path in each locale that has the URL, which
 * can be the same one as before.
 */

/**
 * Get the URLs that change with the given entries.
 * @param {Relocation[]} relocations Entries that may be at another URL.
 * @returns {Map<string, PageChange>} Changes, keyed by the key of the old URL.
 */
export const getPageChanges = (relocations) => {
  /** @type {Map<string, PageChange>} */
  const pages = new Map();
  /** @type {Set<string>} */
  const changedKeys = new Set();

  relocations.forEach(({ id, before, after }) => {
    getLinkContexts(before).forEach((context) => {
      // The path of the index file is fixed
      if (context.isIndexFile) {
        return;
      }

      const { defaultLocale } = (context.collectionFile ?? context.collection)._i18n;

      const displayLocale = /** @type {InternalLocaleCode} */ (
        getEntryDisplayLocale(before.locales, defaultLocale)
      );

      getPathGetters(context).forEach((getPath) => {
        Object.keys(before.locales).forEach((locale) => {
          const oldPath = fillPath({ getPath, context, entry: before, locale });
          const key = oldPath && getLinkKey(oldPath);

          // A link without a path, like `#section`, is one to the current page
          if (!key) {
            return;
          }

          const newPath = fillPath({ getPath, context, entry: after, locale }) || oldPath;

          const { paths } = getOrCreate(pages, key, () => ({
            id,
            displayLocale,
            paths: new Map(),
          }));

          if (paths.has(locale)) {
            return;
          }

          if (getLinkKey(newPath) !== key && isReplaceable(oldPath, newPath)) {
            paths.set(locale, newPath);
            changedKeys.add(key);
          } else {
            paths.set(locale, oldPath);
          }
        });
      });
    });
  });

  return new Map([...pages].filter(([key]) => changedKeys.has(key)));
};

/**
 * Get the new path of a page for a link in content of the given locale. Pages in different locales
 * can have the same path, as Hugo adds the locale by itself, in which case the link leads to the
 * one in the locale of the content.
 * @param {Map<string, PageChange>} changes Changes.
 * @param {string} url URL of the link.
 * @param {InternalLocaleCode} locale Locale of the content.
 * @returns {string | undefined} New path, or `undefined` if the page stays where it is, or the URL
 * is that of another page as well.
 */
export const getNewPagePath = (changes, url, locale) => {
  const key = getLinkKey(url);
  const change = changes.get(key);

  if (!change) {
    return undefined;
  }

  const { id, displayLocale, paths } = change;
  const [firstPath, ...otherPaths] = new Set(paths.values());

  const newPath =
    paths.get(locale) ?? paths.get(displayLocale) ?? (otherPaths.length ? undefined : firstPath);

  return newPath === undefined ||
    getLinkKey(newPath) === key ||
    [...(getPageOwners().get(key) ?? [])].some((ownerId) => ownerId !== id)
    ? undefined
    : newPath;
};
