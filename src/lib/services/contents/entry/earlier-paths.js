import { stripSlashes } from '@sveltia/utils/string';

import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { getSharedEntryFileName } from '$lib/services/contents/collection/nested';
import { getAliasesKey, getAliasKeyPaths } from '$lib/services/contents/entry/aliases';
import { getSlugKey, getUrlSlug } from '$lib/services/contents/entry/slug-key';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { Entry, InternalCollection, InternalEntryCollection } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * An earlier location of an entry, from before it was renamed.
 * @typedef {object} EarlierEntryPath
 * @property {string} subPath Sub path the entry had, as in its key.
 * @property {string[]} paths File paths it had, one for each locale that redirects from it.
 */

/**
 * Normalize a path on the site for a comparison: with a leading slash, and without a trailing one,
 * which an alias may or may not have.
 * @param {string} path Path.
 * @returns {string} Normalized path.
 */
const normalizeSitePath = (path) => `/${stripSlashes(path)}`;

/**
 * Create a regular expression that reads the slug from an entry’s URL, from the `preview_path`
 * option: `{{slug}}` captures it, and any other tag, e.g. a date or a locale, matches a segment.
 * @param {string} template `preview_path` option.
 * @returns {RegExp | undefined} Regular expression, or `undefined` if the URL has no slug in it.
 */
const getSlugRegex = (template) => {
  const parts = normalizeSitePath(template).split(/(\{\{[^}]*\}\})/);

  if (!parts.some((part) => /^\{\{\s*slug\s*\}\}$/.test(part))) {
    return undefined;
  }

  const source = parts
    .map((part) => {
      if (/^\{\{\s*slug\s*\}\}$/.test(part)) {
        return '(?<slug>.+?)';
      }

      return part.startsWith('{{') ? '[^/]*?' : RegExp.escape(part);
    })
    .join('');

  return new RegExp(`^${source}$`);
};

/**
 * Find where the sub path is in an entry’s file path. It ends the path but for the locale suffix
 * and the extension, while a folder, a locale or the extension may share its name, e.g. `en` in
 * `content/posts/en.en.md`, so it’s the last occurrence that starts a segment and ends one or the
 * file name.
 * @param {string} path File path.
 * @param {string} subPath Sub path.
 * @returns {number} Index, or `-1` if the path doesn’t have it.
 */
const getSubPathIndex = (path, subPath) =>
  [...path.matchAll(new RegExp(`(?<=^|/)${RegExp.escape(subPath)}(?=[./]|$)`, 'g'))].at(-1)
    ?.index ?? -1;

/**
 * Get the locations an entry had before it was renamed outside the CMS, e.g. with `git mv`, which
 * the Git host doesn’t carry its history or comments over from. The URL aliases (redirects) the
 * entry keeps, e.g. Hugo’s `aliases`, which the CMS adds when it renames an entry, tell its earlier
 * URLs, which the `preview_path` option tells the slug in. An entry that is there again, e.g. a new
 * one with the earlier slug, is left alone, as the location is now its own.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {Field[]} [args.fields] Field list of the collection.
 * @param {Entry} args.entry Entry.
 * @returns {EarlierEntryPath[]} Earlier locations.
 */
export const getEarlierEntryPaths = ({ collection, fields, entry }) => {
  const aliasesKey = getAliasesKey({ collection, fields });
  const template = /** @type {InternalEntryCollection} */ (collection).preview_path;
  const slugRegex = aliasesKey && template ? getSlugRegex(template) : undefined;

  if (!aliasesKey || !slugRegex) {
    return [];
  }

  const { subPath, locales } = entry;
  // A nested entry stored as the index file has its folder as its URL, without the file name
  const indexFileName = getSharedEntryFileName(collection);

  const indexSuffix =
    indexFileName && subPath.endsWith(`/${indexFileName}`) ? `/${indexFileName}` : '';

  const folder = subPath.includes('/') ? subPath.slice(0, subPath.lastIndexOf('/') + 1) : '';
  /** @type {Set<string> | undefined} */
  let existingSubPaths;

  /**
   * Check whether an entry is at the given location, listing the collection’s entries only once an
   * alias has given one, as most entries have none.
   * @param {string} earlierSubPath Sub path.
   * @returns {boolean} Result.
   */
  const isTaken = (earlierSubPath) => {
    existingSubPaths ??= new Set(getEntriesByCollection(collection.name).map((e) => e.subPath));

    return existingSubPaths.has(earlierSubPath);
  };

  /** @type {Map<string, Set<string>>} */
  const earlier = new Map();
  const slugKey = getSlugKey({ collection });
  const defaultContent = slugKey ? locales[collection._i18n.defaultLocale]?.content : undefined;

  Object.values(locales).forEach(({ slug, path, content: localeContent }) => {
    // With the `slug_field` option, the aliases of the other locales tell their earlier URLs rather
    // than file names, which the default locale’s tell instead
    const content = slugKey ? defaultContent : localeContent;

    // A slug written by hand in the property tells nothing about the file name either
    if (!content || getUrlSlug({ content, slugKey, slug }) !== slug) {
      return;
    }

    // The slug is the path without an extension, or its last segment, e.g. with folders. A slug
    // made up otherwise, e.g. translated, doesn’t tell an earlier path
    const slugIsPath = slug === subPath;
    const index = getSubPathIndex(path, subPath);

    if ((!slugIsPath && `${folder}${slug}` !== subPath) || index === -1) {
      return;
    }

    // A list, or a single redirect, which `jekyll-redirect-from` takes as a string too
    [
      content[aliasesKey],
      ...getAliasKeyPaths(content, aliasesKey).map((keyPath) => content[keyPath]),
    ]
      .filter(isNonEmptyString)
      .forEach((alias) => {
        const captured = slugRegex.exec(normalizeSitePath(alias))?.groups?.slug;

        // A slug with a `.` or `..` segment, or an empty one, would point outside the entry’s
        // folder, e.g. at another entry, which a stray or crafted alias mustn’t mix in
        const earlierSlug = captured?.split('/').every((segment) => !/^\.{0,2}$/.test(segment))
          ? captured
          : undefined;

        const earlierSubPath =
          earlierSlug && (slugIsPath ? `${earlierSlug}${indexSuffix}` : `${folder}${earlierSlug}`);

        if (!earlierSubPath || earlierSubPath === subPath || isTaken(earlierSubPath)) {
          return;
        }

        const paths = earlier.get(earlierSubPath) ?? new Set();

        paths.add(`${path.slice(0, index)}${earlierSubPath}${path.slice(index + subPath.length)}`);
        earlier.set(earlierSubPath, paths);
      });
  });

  return [...earlier].map(([earlierSubPath, paths]) => ({
    subPath: earlierSubPath,
    paths: [...paths],
  }));
};
