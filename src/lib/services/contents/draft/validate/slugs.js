import { _ } from '@sveltia/i18n';

import { slugify } from '$lib/services/common/slug';
import { cmsConfig } from '$lib/services/config';
import { getOrphanedCompanionEntries } from '$lib/services/contents/collection/companions';
import {
  getEntriesByCollection,
  getEntriesInCollectionFolder,
} from '$lib/services/contents/collection/entries';
import { getNameInFolder, getSharedEntryFileName } from '$lib/services/contents/collection/nested';
import { getSlugOptions } from '$lib/services/contents/collection/slug';
import { getDraftEntryLocation } from '$lib/services/contents/draft/save/entry-path';
import {
  getEditableSlug,
  getLocalizedSubPath,
  getSlugDirPath,
  isExistingNestedFile,
} from '$lib/services/contents/draft/slugs';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { getSlugKey, getUrlSlug } from '$lib/services/contents/entry/slug-key';
import { getRegex } from '$lib/services/utils/regex';
import { getPullRequestEntries } from '$lib/services/workflow';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * EntryValidityState,
 * InternalLocaleCode,
 * LocaleValidityMap,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 */

/**
 * What stops a slug from being used: it’s empty, contains a slash or whitespace (other than a plain
 * space, if the slug is meant to have them) or starts with a dot, doesn’t match the collection’s
 * `pattern` slug option, or is taken by another entry.
 * @typedef {'empty' | 'invalid' | 'pattern' | 'duplicate'} SlugValidationError
 */

/**
 * Get the other entries of the collection the draft belongs to: the published ones and the
 * unpublished ones, leaving out any version of the entry being edited, told apart by the draft’s
 * ID as well as the original entry’s paths. A new entry has no original, yet it’s saved under the
 * draft’s ID with Editorial Workflow, and once it is, the draft is validated again — to see whether
 * the entry can be sent for review — while the saved entry already holds its slug and values. The
 * published ones include every entry stored in the collection folder, even those the collection’s
 * `filter` option leaves out: they can belong to another collection sharing the folder, and their
 * files can’t be overwritten either. With Editorial Workflow, a draft that has already renamed the
 * entry leaves the published version behind under the old slug, so that version has to be
 * recognized as the same entry — otherwise reverting the slug looks like a conflict. The
 * unpublished entries are concatenated rather than swapped over their published versions, because
 * a draft that renamed an entry leaves the published file behind, so both slugs are still in use.
 * The new entries riding along in the pull request of an entry of another collection count too.
 * @param {EntryDraft} draft Entry draft.
 * @param {object} [options] Options.
 * @param {boolean} [options.inFolder] Whether to include every published entry stored in the
 * collection folder, and the companion files left there without an entry. When `false`, only the
 * published entries the collection lists, which pass its `filter` option, are included.
 * @returns {(Entry | UnpublishedEntry)[]} Entries.
 */
export const getOtherEntries = (draft, { inFolder = true } = {}) => {
  // An entry in the Editorial Workflow has previous paths
  const { id, collectionName, originalEntry } =
    /** @type {EntryDraft & { originalEntry?: UnpublishedEntry }} */ (draft);

  // Every file path this entry occupies
  const ownPaths = new Set(
    originalEntry ? getEntryPaths(originalEntry, { includePrevious: true }) : [],
  );

  return [
    ...(inFolder ? getEntriesInCollectionFolder : getEntriesByCollection)(collectionName),
    ...getPullRequestEntries(collectionName),
    // A companion file without a main entry must not be taken over. It’s no entry of the collection
    ...(inFolder ? getOrphanedCompanionEntries(collectionName) : []),
  ].filter(
    (entry) =>
      entry.id !== id && !Object.values(entry.locales).some(({ path }) => ownPaths.has(path)),
  );
};

/**
 * Get the slugs taken by the other entries of the collection, for each locale of the draft’s slugs.
 * A locale-agnostic slug, under the `_` key, can collide with another entry’s slug in any locale.
 * The entry’s own original slug in a locale never counts as taken in that locale; in another
 * locale, it can be another entry’s slug, which would be overwritten. For an entry stored as a
 * regular file in a collection with nested entries, only the entries in the folder it goes to
 * count, by their file names, because the slug of an entry there is otherwise its sub path. With
 * localized slugs, that’s the folder’s localized counterpart in each locale but the default one.
 * See {@link getSlugDirPath}.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode[]} [locales] Locales to get the taken slugs for. Default: the locales
 * of the draft’s slugs.
 * @returns {Record<InternalLocaleCode, string[]>} Taken slugs for each locale.
 */
export const getTakenSlugs = (draft, locales = Object.keys(draft.currentSlugs)) => {
  const { originalSlugs, collection, isIndexFile, defaultLocale } = draft;
  const otherEntries = getOtherEntries(draft);
  const slugKey = getSlugKey({ collection, isIndexFile });

  /**
   * Get the slugs of an entry that a slug in the given locale can collide with. With the
   * `slug_field` option, the default locale’s slug names the files of every locale, so it collides
   * with any of them, while another locale’s is only a slug in the URL.
   * @param {Entry} entry Entry.
   * @param {InternalLocaleCode} locale Locale.
   * @returns {(string | undefined)[]} Slugs.
   */
  const getSlugsInLocale = (entry, locale) => {
    if (locale === '_' || (slugKey && locale === defaultLocale)) {
      return Object.values(entry.locales).map(({ slug }) => slug);
    }

    const { slug, content } = entry.locales[locale] ?? {};

    return [getUrlSlug({ content, slugKey, slug })];
  };

  /**
   * Get the names of the files an entry has in a folder that a slug in the given locale can collide
   * with.
   * @param {Entry} entry Entry.
   * @param {InternalLocaleCode} locale Locale.
   * @param {string} dirPath Folder path.
   * @returns {(string | undefined)[]} Names.
   */
  const getNamesInLocale = ({ locales: localizedEntries }, locale, dirPath) =>
    Object.entries(localizedEntries)
      .filter(([_locale]) => locale === '_' || locale === _locale)
      .map(([, localizedEntry]) =>
        getNameInFolder(getLocalizedSubPath(collection, localizedEntry), dirPath),
      );

  return Object.fromEntries(
    locales.map((locale) => {
      const ownSlug = originalSlugs[locale] ?? originalSlugs._;
      // A locale-agnostic slug is stored in the folder chosen in the default locale
      const dirPath = getSlugDirPath(draft, locale === '_' ? undefined : locale);

      const slugs = otherEntries.flatMap((entry) =>
        dirPath === undefined
          ? getSlugsInLocale(entry, locale).filter((slug) => slug !== ownSlug)
          : getNamesInLocale(entry, locale, dirPath),
      );

      return [locale, slugs.filter((slug) => typeof slug === 'string')];
    }),
  );
};

/**
 * Check whether a slug is meant to contain spaces, because the global `sanitize_replacement` slug
 * option contains one.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/1093
 */
const slugCanHaveSpaces = () =>
  cmsConfig.current?.slug?.sanitize_replacement?.includes(' ') ?? false;

/**
 * Check whether the given slug can be used.
 * @param {object} args Arguments.
 * @param {string | undefined} args.slug Slug to check, as typed.
 * @param {boolean} [args.required] Whether the slug must be given. An empty slug that isn’t
 * required is valid, as the slug template fills it instead.
 * @param {[string | RegExp, string]} [args.pattern] The collection’s `pattern` slug option.
 * @param {boolean} [args.allowSpaces] Whether the slug can contain plain spaces. Defaults to
 * whether the global `sanitize_replacement` slug option contains one.
 * @param {string[]} [args.takenSlugs] Slugs taken by the other entries.
 * @param {InternalLocaleCode} [args.locale] Locale of the slug, used to slugify it the same way it
 * will be saved.
 * @returns {SlugValidationError | undefined} What stops the slug from being used, or `undefined` if
 * it can be used.
 */
export const validateSlug = ({
  slug,
  required = true,
  pattern,
  allowSpaces = slugCanHaveSpaces(),
  takenSlugs = [],
  locale,
}) => {
  const trimmedSlug = slug?.trim() ?? '';

  if (!trimmedSlug) {
    return required ? 'empty' : undefined;
  }

  // A slash or whitespace would break the file path and URL structure. A plain space is fine if the
  // slug is meant to have them; `slugify` turns any run of them into the replacement on save
  if ((allowSpaces ? /[/]|[^\S ]/ : /[/\s]/).test(/** @type {string} */ (slug))) {
    return 'invalid';
  }

  // A file name starting with a dot makes a dot file, which is hidden and skipped when the
  // repository files are listed, so the entry would be lost once saved. `slugify` removes the dot,
  // but a slug meant to be hidden is rejected rather than silently saved under another one
  if (trimmedSlug.startsWith('.')) {
    return 'invalid';
  }

  if (Array.isArray(pattern)) {
    const regex = getRegex(pattern[0]);

    if (regex && !regex.test(trimmedSlug)) {
      return 'pattern';
    }
  }

  // Compare the slug the way it will be saved
  if (takenSlugs.includes(slugify(trimmedSlug, { locale }))) {
    return 'duplicate';
  }

  return undefined;
};

/**
 * Get the message for the given slug validation error.
 * @param {object} args Arguments.
 * @param {SlugValidationError} args.error Error.
 * @param {[string | RegExp, string]} [args.pattern] The collection’s `pattern` slug option, whose
 * second item is the message for a slug that doesn’t match.
 * @returns {string} Message.
 */
export const getSlugValidationMessage = ({ error, pattern }) =>
  error === 'pattern' && pattern?.[1] ? pattern[1] : _(`edit_slug_error.${error}`);

/**
 * Check whether the slug of the given locale has to be validated. For a new entry, that’s when the
 * slug editor is shown. For an existing entry, that’s when the slug has been edited, except in a
 * collection where every entry is an index file within a folder of its own: there the slug editor
 * renames the folder, which goes by different rules than a slug, and a localized slug is a sub
 * path.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale, or `_` for a locale-agnostic slug.
 * @returns {boolean} Result.
 */
const isSlugEditable = ({ draft, locale }) => {
  const { collection, isNew, currentLocales, currentSlugs, originalSlugs, slugEditor } = draft;

  // The slug can only be edited in an entry collection; the slug of a file/singleton collection’s
  // entry is the file name
  if (collection._type !== 'entry') {
    return false;
  }

  // Only validate slugs for locales that are currently enabled. A disabled locale’s slug is not
  // written to disk, so an empty value should not block saving.
  // @see https://github.com/sveltia/sveltia-cms/issues/740
  if (locale !== '_' && !currentLocales?.[locale]) {
    return false;
  }

  if (isNew) {
    return !!slugEditor[locale];
  }

  return currentSlugs[locale] !== originalSlugs[locale] && !getSharedEntryFileName(collection);
};

/**
 * Check whether the files of an existing entry can be given names other than the slugs that have
 * been checked. With the `slug_field` option, every file is named after the default locale’s slug,
 * so a file named after its localized slug, written before the option was turned on, takes that
 * name on the next save, as does the file of a locale just enabled. For an entry stored as a
 * regular file in a collection with nested entries, a slug shared by the locales renames all the
 * files, which can be in different folders.
 * @param {EntryDraft} draft Entry draft.
 * @returns {boolean} Result.
 */
const canRenameOtherFiles = (draft) => {
  const { collection, isIndexFile, isNew, currentSlugs, originalSlugs } = draft;

  if (isNew) {
    return false;
  }

  return (
    !!getSlugKey({ collection, isIndexFile }) ||
    (isExistingNestedFile(draft) &&
      Object.entries(currentSlugs).some(([locale, slug]) => slug !== originalSlugs[locale]))
  );
};

/**
 * Find a locale of an existing entry whose file would be written over another entry’s. See
 * {@link canRenameOtherFiles} for when that can happen even if the slugs aren’t taken.
 * @param {EntryDraft} draft Entry draft.
 * @returns {InternalLocaleCode | undefined} Locale.
 */
const findTakenFileLocale = (draft) => {
  if (!canRenameOtherFiles(draft)) {
    return undefined;
  }

  const { originalEntry, currentLocales } = draft;
  /** @type {Set<string> | undefined} */
  let otherPaths;

  return Object.keys(currentLocales).find((locale) => {
    if (!currentLocales[locale]) {
      return false;
    }

    const { path } = getDraftEntryLocation(draft, locale);

    // The file stays where it is
    if (originalEntry?.locales[locale]?.path === path) {
      return false;
    }

    otherPaths ??= new Set(getOtherEntries(draft).flatMap((entry) => getEntryPaths(entry)));

    return otherPaths.has(path);
  });
};

/**
 * Validate the slugs and return the results. A slug is validated when the user can edit it: in a
 * new entry with the slug editor shown, or in an existing entry whose slug has been edited.
 * @param {EntryDraft} draft Draft to validate.
 * @returns {{ valid: boolean, validities: LocaleValidityMap }} Validation results.
 */
export const validateSlugs = (draft) => {
  const { collection, isNew, currentSlugs, slugEditor } = draft;
  /** @type {LocaleValidityMap} */
  const validities = {};
  let valid = true;
  /** @type {Record<InternalLocaleCode, string[]> | undefined} */
  let takenSlugs;
  // The options are only used for an entry collection, where the slug can be edited
  const { editorRequired, pattern } = getSlugOptions(collection);
  const allowSpaces = slugCanHaveSpaces();
  // A slug editor that has never been shown, e.g. in a closed sidebar panel, hasn’t set its slug
  // yet, and the slug must still be given
  const locales = new Set([...Object.keys(currentSlugs), ...Object.keys(slugEditor)]);
  const takenFileLocale = findTakenFileLocale(draft);

  if (takenFileLocale) {
    locales.add(takenFileLocale);
  }

  locales.forEach((locale) => {
    const currentSlug = currentSlugs[locale];
    const slug = currentSlug && getEditableSlug(draft, currentSlug);

    let error = isSlugEditable({ draft, locale })
      ? validateSlug({
          slug,
          // An existing entry always needs a slug, while a new entry’s slug can come from the
          // template
          required: !isNew || editorRequired,
          pattern,
          allowSpaces,
          // Only look for other entries when the slug could collide with one
          takenSlugs: slug?.trim() ? (takenSlugs ??= getTakenSlugs(draft))[locale] : [],
          locale,
        })
      : undefined;

    if (locale === takenFileLocale) {
      error ??= 'duplicate';
    }

    /** @type {EntryValidityState} */
    const validity = {
      valueMissing: error === 'empty',
      patternMismatch: error === 'invalid',
      customError: error === 'pattern',
      duplicateError: error === 'duplicate',
      valid: !error,
    };

    if (error) {
      valid = false;
      validity.customErrorMessage = getSlugValidationMessage({ error, pattern });
    }

    validities[locale] = { _slug: validity };
  });

  return { valid, validities };
};
