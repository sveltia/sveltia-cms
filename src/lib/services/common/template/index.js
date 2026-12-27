import { getDateTimeParts } from '@sveltia/utils/datetime';
import { truncate } from '@sveltia/utils/string';

import { getSlugTimeZone, trimSlugEnd } from '$lib/services/common/slug';
import { replaceTemplatePlaceholder } from '$lib/services/common/template/replacers';
import { replaceTemplateTags } from '$lib/services/common/template/tags';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getOrphanedCompanionEntries } from '$lib/services/contents/collection/companions';
import { getEntriesInCollectionFolder } from '$lib/services/contents/collection/entries';
import { getIdentifierFieldName } from '$lib/services/contents/collection/identifier';
import { getNameInFolder } from '$lib/services/contents/collection/nested';
import { getSlugKey, getUrlSlug } from '$lib/services/contents/entry/slug-key';
import { getOrCreate, memoizeOnSources } from '$lib/services/utils/cache';
import { foldFileName, renameIfNeeded } from '$lib/services/utils/file';
import { getPullRequestEntries, unpublishedEntries } from '$lib/services/workflow';
import {
  getMaxSlugBytes,
  getSlugByteLength,
  truncateSlugBytes,
} from '$lib/services/workflow/branch';

/**
 * @import { ReplaceContext } from '$lib/services/common/template/replacers';
 * @import { Entry, FillTemplateOptions, InternalLocaleCode } from '$lib/types/private';
 */

/**
 * Existing slugs of each collection, by locale and folder. A slug is filled on every keystroke
 * while a new entry’s slug is previewed, for each locale, so the slugs of the whole collection
 * folder are only gathered again once the entries in it or the unpublished entries are replaced.
 * @type {Map<string, () => {
 * folderEntries: Entry[],
 * slugs: Map<string, { names: string[], foldedNames: Set<string> }>,
 * }>}
 */
const existingSlugCache = new Map();

/**
 * Creates existing slugs list for uniqueness validation. With Editorial Workflow, the entries that
 * are still in a pull request count as well: a new entry taking the slug of one of them would take
 * its file path and its workflow branch too. So do the new entries riding along in the pull request
 * of an entry of another collection, whose files would collide when it’s published. Every entry
 * stored in the collection folder counts, including those the collection’s `filter` option leaves
 * out, which can belong to another collection sharing the folder.
 * @param {string} collectionName Collection name.
 * @param {string | undefined} locale Locale string.
 * @param {string} [dirPath] Folder within the collection folder the new entry goes to, as chosen
 * with the path editor of a collection with nested entries. The slug of an entry there is its sub
 * path, e.g. `docs/intro`, so only the entries directly in the folder are taken into account, by
 * their file names.
 * @param {object} [options] Options.
 * @param {string} [options.slugKey] Property name of the localized slug, with the `slug_field`
 * option.
 * @param {string} [options.defaultLocale] Default locale, which is only needed with `slugKey`.
 * @returns {{ names: string[], foldedNames: Set<string> }} List of existing slugs, and the same
 * folded with `foldFileName()` for a quick lookup.
 */
const getExistingSlugs = (collectionName, locale, dirPath, { slugKey, defaultLocale } = {}) => {
  const getCache = getOrCreate(existingSlugCache, collectionName, () =>
    memoizeOnSources(
      // The entries themselves are included to notice a change in the companion files too
      () => [
        getEntriesInCollectionFolder(collectionName),
        unpublishedEntries.current,
        allEntries.current,
      ],
      (folderEntries, _pullRequestEntries, _allEntries) => ({
        // A companion file without a main entry must not be taken over by a new entry
        folderEntries: [...folderEntries, ...getOrphanedCompanionEntries(collectionName)],
        slugs: new Map(),
      }),
    ),
  );

  const { folderEntries, slugs: cache } = getCache();

  /**
   * Get the slugs an entry takes in the locale. With the `slug_field` option, the default locale’s
   * slug names the files of every locale, while another locale’s is only a slug in the URL.
   * @param {Entry} entry Entry.
   * @returns {(string | undefined)[]} Slugs.
   */
  const getEntrySlugs = ({ slug, locales }) => {
    if (slugKey && locale === defaultLocale) {
      return [slug, ...Object.values(locales).map((localizedEntry) => localizedEntry.slug)];
    }

    if (!locale) {
      return [slug];
    }

    const { slug: fileSlug, content } = locales[locale] ?? {};

    return [getUrlSlug({ content, slugKey, slug: fileSlug })];
  };

  const cacheKey = JSON.stringify([locale ?? null, dirPath ?? null, slugKey ?? null]);

  return getOrCreate(cache, cacheKey, () => {
    const slugs = /** @type {string[]} */ (
      [...folderEntries, ...getPullRequestEntries(collectionName)]
        .flatMap(getEntrySlugs)
        .filter(Boolean)
    );

    const names =
      dirPath === undefined ? slugs : slugs.flatMap((slug) => getNameInFolder(slug, dirPath) ?? []);

    return { names, foldedNames: new Set(names.map(foldFileName)) };
  });
};

/**
 * Fills a template string with values from the given options.
 * @param {string} template Template string literal containing tags like `{{title}}`.
 * @param {FillTemplateOptions} options Options.
 * @returns {string} Filled template that can be used for an entry slug, path, etc.
 * @see https://decapcms.org/docs/configuration-options/#slug-type
 * @see https://decapcms.org/docs/configuration-options/#slug
 * @see https://decapcms.org/docs/collection-folder/#media-and-public-folder
 * @see https://sveltiacms.app/docs/collections/entries/slugs#defining-entry-slugs
 * @see https://sveltiacms.app/docs/media/internal/folders#using-placeholders
 */
export const fillTemplate = (template, options) => {
  const {
    collection,
    collectionFile,
    content: valueMap,
    currentSlug,
    locale,
    dateTimeParts,
    isIndexFile = false,
    dirPath,
    numberedSlugs,
  } = options;

  const { _type, name: collectionName } = collection;
  const identifierField = getIdentifierFieldName(_type === 'entry' ? collection : undefined);
  const { _file: { basePath, fullPathRegEx } = {} } = _type === 'entry' ? collection : {};
  const maxlength = cmsConfig.current?.slug?.maxlength;

  /** @type {ReplaceContext} */
  const context = {
    replaceSubContext: {
      ...options,
      dateTimeParts: dateTimeParts ?? getDateTimeParts({ timeZone: getSlugTimeZone() }),
      identifierField,
      basePath,
      fullPathRegEx,
    },
    getFieldArgs: {
      collectionName,
      fileName: collectionFile?.name,
      keyPath: '',
      valueMap,
      isIndexFile,
    },
  };

  // Use a negative lookahead assertion to support nested template tags in transformations like
  // `{{fields.slug | default('{{fields.title}}')}}` or `{{draft | ternary('{{subtitle}}',
  // '{{title}}')}}`
  let slug = replaceTemplateTags(template, (_match, tag) =>
    replaceTemplatePlaceholder(tag, context),
  ).trim();

  // We don’t have to rename it when creating a path with a slug given. Skip truncation because the
  // slug has already been truncated during its own generation, and truncating the entire filled
  // path template (e.g. `{{slug}}/+page`) would break the non-slug parts of the path.
  if (currentSlug) {
    return slug;
  }

  // A cut may leave the replacement character at the end, which is a hyphen by default but can be
  // configured with `slug.sanitize_replacement`, and dots, which Windows drops from a file name;
  // they go with `trimSlugEnd()`
  let maxBytes = Infinity;

  // Truncate a long slug if the `slug.maxlength` option is set. Leave the end alone if the slug
  // isn’t cut
  if (typeof maxlength === 'number') {
    const truncated = truncate(slug, maxlength, { ellipsis: '' });

    slug = truncated === slug ? slug : trimSlugEnd(truncated);
  } else {
    // Otherwise, cap the slug in bytes so the file name and the Editorial Workflow branch name stay
    // valid. Existing entries are never renamed, since this only applies to a new slug
    maxBytes = getMaxSlugBytes({ collectionName, dirPath });

    if (getSlugByteLength(slug) > maxBytes) {
      slug = trimSlugEnd(truncateSlugBytes(slug, maxBytes));
    }
  }

  // `slugify` removes the trailing dots of a value, but the template may still end with one, as in
  // `{{title}}.`, which Windows drops from a file name. A replacement character in front of it goes
  // as well, like after a cut
  if (slug.endsWith('.')) {
    slug = trimSlugEnd(slug);
  }

  const slugKey = getSlugKey({ collection, isIndexFile });

  const { names: existingSlugs, foldedNames } = getExistingSlugs(collectionName, locale, dirPath, {
    slugKey,
    defaultLocale: slugKey ? collection._i18n.defaultLocale : undefined,
  });

  /**
   * Make the given slug unique. A dot in a slug is part of the name rather than a file extension,
   * so a number goes at the end.
   * @param {string} str Slug.
   * @returns {string} Unique slug.
   */
  const rename = (str) => renameIfNeeded(str, existingSlugs, { hasExtension: false, foldedNames });
  const filledSlug = slug;
  let uniqueSlug = rename(slug);

  // If the number pushes the slug over the cap, the slug in front of it gives way, so the number
  // stays distinct, like Decap CMS. Another number may be needed then, so try again
  while (maxBytes !== Infinity && getSlugByteLength(uniqueSlug) > maxBytes) {
    const suffixBytes = getSlugByteLength(uniqueSlug) - getSlugByteLength(slug);

    slug = trimSlugEnd(truncateSlugBytes(slug, maxBytes - suffixBytes));
    uniqueSlug = rename(slug);
  }

  if (uniqueSlug !== filledSlug) {
    numberedSlugs?.set(/** @type {InternalLocaleCode} */ (locale), filledSlug);
  }

  return uniqueSlug;
};
