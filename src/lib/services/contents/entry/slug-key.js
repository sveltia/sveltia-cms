import { hasNestedEntries } from '$lib/services/contents/collection/nested';
import { hasLocalizedSlugs } from '$lib/services/contents/collection/slug';
import { getManagedKey } from '$lib/services/contents/entry/managed-key';

/**
 * @import {
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalEntryCollection,
 * } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Property name used to store a localized slug when the `slug_field` option is `true`. It’s the
 * front matter property Hugo builds a page’s URL from.
 * @see https://gohugo.io/content-management/urls/#slug
 */
export const DEFAULT_SLUG_KEY = 'slug';

/**
 * Get the property name used to store the localized slug of an entry in the given collection, with
 * the `slug_field` option. When it’s in use, every locale’s file is named after the default
 * locale’s slug, and the slug of each other locale is stored in this property instead.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file, whose name
 * is fixed.
 * @returns {FieldKeyPath | undefined} Property name, or `undefined` if the option is not in effect:
 * it’s not set, a field with the same name is configured, the collection is not an entry
 * collection, the slugs aren’t localized with a file for each locale, or the entries are nested.
 */
export const getSlugKey = ({ collection, isIndexFile = false }) => {
  const { slug_field: option, fields } = /** @type {InternalEntryCollection} */ (collection ?? {});

  if (!option || isIndexFile) {
    return undefined;
  }

  const key = getManagedKey({ collection, fields, option, defaultKey: DEFAULT_SLUG_KEY });

  return key && hasLocalizedSlugs(collection) && !hasNestedEntries(collection) ? key : undefined;
};

/**
 * Get the slug an entry has in its URL in a locale: the one stored in the property named with the
 * `slug_field` option, or the file slug without it.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} [args.content] Content of the locale.
 * @param {FieldKeyPath} [args.slugKey] Property name from {@link getSlugKey}.
 * @param {string} [args.slug] File slug of the locale.
 * @returns {string | undefined} URL slug.
 */
export const getUrlSlug = ({ content, slugKey, slug }) => {
  const value = slugKey ? content?.[slugKey] : undefined;

  // YAML reads a slug like `2020` as a number
  return (typeof value === 'string' && value) || Number.isFinite(value) ? String(value) : slug;
};

/**
 * Store the URL slug of a locale other than the default in the content. The property is removed if
 * the slug is the same as the file slug, which the site then uses.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content, modified in place.
 * @param {FieldKeyPath} args.slugKey Property name from {@link getSlugKey}.
 * @param {string | undefined} args.urlSlug Slug in the locale.
 * @param {string} args.fileSlug File slug, which the default locale’s slug is.
 */
export const setUrlSlug = ({ content, slugKey, urlSlug, fileSlug }) => {
  if (!urlSlug || urlSlug === fileSlug) {
    delete content[slugKey];
  } else if (String(content[slugKey]) !== urlSlug) {
    // A number is left as it is, rather than turned into a string by the save
    content[slugKey] = urlSlug;
  }
};
