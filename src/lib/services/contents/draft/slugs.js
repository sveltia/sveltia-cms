import { stripSlashes } from '@sveltia/utils/string';

import { fillTemplate } from '$lib/services/common/template';
import { getOrphanedCompanionEntries } from '$lib/services/contents/collection/companions';
import { getEntriesInCollectionFolder } from '$lib/services/contents/collection/entries';
import { getIndexFile } from '$lib/services/contents/collection/entries/index-file';
import {
  getEntryDirPath,
  getSharedEntryFileName,
  hasNestedFileEntries,
  stripIndexFileName,
  usesCustomEntryPath,
} from '$lib/services/contents/collection/nested';
import { localizeDirPath } from '$lib/services/contents/collection/nested/i18n';
import {
  getLocalizingKeyPaths,
  getSlugOptions,
  hasLocalizedSlugs,
  SLUG_EDITOR_TAG,
} from '$lib/services/contents/collection/slug';
import { getVisibleValues, getVisibleValueSnapshot } from '$lib/services/contents/draft/conditions';
import { getValueMapVersion } from '$lib/services/contents/draft/create/versioned-map.svelte';
import {
  fillCanonicalSlug,
  getContentDateTimeParts,
} from '$lib/services/contents/entry/canonical-slug';
import { getFileSubPath } from '$lib/services/contents/entry/paths';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import { hasAnyCondition } from '$lib/services/contents/fields/condition-shape';
import { getOrCreate } from '$lib/services/utils/cache';
import { getBaseName } from '$lib/services/utils/file';
import { isNumeric } from '$lib/services/utils/number';
import { getPullRequestEntries } from '$lib/services/workflow';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * EntryFileMap,
 * EntrySlugVariants,
 * FillTemplateOptions,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * LocaleSlugMap,
 * LocalizedEntry,
 * PendingEntry,
 * } from '$lib/types/private';
 */

/**
 * Replace blob URLs in the value map with the actual file names (without extension) so that asset
 * fields (image, file) can be used in slug templates.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {EntryFileMap} files Draft file map keyed by blob URL.
 * @returns {FlattenedEntryContent} Value map with blob URLs replaced.
 * @see https://github.com/sveltia/sveltia-cms/issues/710
 */
export const resolveBlobURLs = (valueMap, files) => {
  const resolved = { ...valueMap };

  Object.entries(resolved).forEach(([key, value]) => {
    if (typeof value === 'string' && value.startsWith('blob:') && files[value]) {
      resolved[key] = files[value].file.name.replace(/\.[^.]+$/, '');
    }
  });

  return resolved;
};

/**
 * Random values generated for each entry draft’s slug. See {@link getRandomValues}.
 * @type {WeakMap<EntryDraft, Map<string, string>>}
 */
const randomValueMaps = new WeakMap();

/**
 * Get the random values generated so far for the given draft’s slug, such as the one for a
 * `{{uuid}}` tag. A new entry’s slug is shown while it’s being edited, so reusing them keeps the
 * slug from changing on every keystroke, and the saved slug the same as the one shown.
 * @param {EntryDraft} draft Entry draft.
 * @returns {Map<string, string>} Random values keyed by what they stand for.
 */
export const getRandomValues = (draft) => getOrCreate(randomValueMaps, draft, () => new Map());

/**
 * Get the folder chosen with the path editor of a collection with nested entries, in the given
 * locale. The folder is chosen in the default locale; when the slugs are localized, so are the
 * folders, and the entry’s file in another locale goes to the localized counterpart instead. The
 * entry’s slug is checked against that folder, and the entry is saved there, so both take it from
 * here.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} [locale] Locale. Default: the default locale.
 * @returns {string} Folder path without leading and trailing slashes. An empty string for the
 * collection folder.
 * @see https://github.com/sveltia/sveltia-cms/issues/962
 */
export const getChosenDirPath = ({ collection, currentPath }, locale) =>
  localizeDirPath({
    collection,
    dirPath: stripSlashes(currentPath ?? ''),
    locale: locale ?? collection._i18n.defaultLocale,
  });

/**
 * Check whether the draft is of an existing entry stored as a regular file in a collection with
 * nested entries. Its slug is its sub path, e.g. `docs/intro`, of which only the last segment, the
 * file name, can be edited as a slug. The folder is chosen with the path editor.
 * @param {EntryDraft} draft Entry draft.
 * @returns {boolean} Result.
 */
export const isExistingNestedFile = ({ collection, isNew, isIndexFile }) =>
  !isNew && !isIndexFile && hasNestedFileEntries(collection);

/**
 * Get the part of a slug that can be edited: the file name for an existing entry stored as a
 * regular file in a collection with nested entries, or else the slug as is.
 * @param {EntryDraft} draft Entry draft.
 * @param {string} slug Slug in the draft.
 * @returns {string} Editable part of the slug.
 */
export const getEditableSlug = (draft, slug) =>
  isExistingNestedFile(draft) ? getBaseName(slug) : slug;

/**
 * Get the sub path of an entry’s file in a locale, in a collection with nested entries. That’s
 * usually the slug as well, but the slug is only the file name where the collection’s `path` option
 * has more segments, e.g. `{{year}}/{{slug}}`, so the sub path is taken from the file path.
 * @param {InternalCollection} collection Collection.
 * @param {LocalizedEntry} localizedEntry Entry in the locale.
 * @returns {string} Sub path.
 */
export const getLocalizedSubPath = (collection, { path, slug }) =>
  getFileSubPath({
    collection: /** @type {InternalEntryCollection} */ (collection),
    path,
    fallback: slug,
  });

/**
 * Get the folder the file of an existing entry goes to in the given locale, in a collection with
 * nested entries where each entry is a regular file. Unless another folder is chosen with the path
 * editor, the file stays in the folder it’s in, even if that’s not the localized counterpart of the
 * default locale’s folder. A locale without a file yet goes to that counterpart.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} [locale] Locale. Default: the default locale.
 * @returns {string} Folder path without leading and trailing slashes. An empty string for the
 * collection folder.
 */
const getExistingFileDirPath = (draft, locale = draft.collection._i18n.defaultLocale) => {
  const { collection, originalPath, currentPath } = draft;

  // Both are blank without the path editor
  if (stripSlashes(originalPath ?? '') !== stripSlashes(currentPath ?? '')) {
    return getChosenDirPath(draft, locale);
  }

  const { subPath, locales } = /** @type {Entry} */ (draft.originalEntry);
  // A partial entry, without the locales, can stand in for the original
  const localizedEntry = locales?.[locale];

  return localizedEntry
    ? getEntryDirPath(getLocalizedSubPath(collection, localizedEntry))
    : localizeDirPath({ collection, dirPath: getEntryDirPath(subPath), locale });
};

/**
 * Get the folder where an entry’s slug is filed as a bare name, in a collection with nested entries
 * where the entry’s file is named after its slug. For a new entry, that’s the folder chosen with
 * the path editor; an existing entry stays in its folder unless another one is chosen. The slug of
 * an entry in such a collection is otherwise its sub path, e.g. `docs/intro`, so a new or edited
 * name has to be unique among the entries in that folder rather than compared with the sub paths of
 * every entry. Where every entry shares one file name, the entry gets a folder of its own, which is
 * checked with the path instead. In another locale, that’s the localized counterpart of the folder;
 * see {@link getChosenDirPath}.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} [locale] Locale to get the folder in. Default: the default locale.
 * @returns {string | undefined} Folder path without leading and trailing slashes, or `undefined`
 * if the slug in the locale is an existing sub path or the path editor doesn’t decide where it
 * goes.
 * @see https://github.com/sveltia/sveltia-cms/issues/962
 */
export const getSlugDirPath = (draft, locale) => {
  if (isExistingNestedFile(draft)) {
    return getExistingFileDirPath(draft, locale);
  }

  const { collection, isNew, originalLocales } = draft;
  const isNewInLocale = isNew || (!!locale && !originalLocales?.[locale]);

  if (!isNewInLocale || !usesCustomEntryPath(draft) || getSharedEntryFileName(collection)) {
    return undefined;
  }

  return getChosenDirPath(draft, locale);
};

/**
 * Get the values of a locale that fill a slug, without those of hidden fields. With a `condition`
 * option, working them out means going through all the values, so the shared result for the value
 * map’s current version is used. A draft without a live value map has no version to share by.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {FlattenedEntryContent} Values, which mustn’t be changed.
 */
const getSlugValues = (draft, locale) =>
  hasAnyCondition(draft.fields) && getValueMapVersion(draft.currentValues[locale]) !== undefined
    ? getVisibleValueSnapshot(draft, locale)
    : getVisibleValues(draft, locale);

/**
 * Get the date/time parts that fill the date/time tags, e.g. `{{year}}`, in a new entry’s slug and
 * path templates. Like Decap CMS, they come from the entry’s date, which is the value of the first
 * DateTime field named `date`, `publishDate` or `publish_date` in the default locale, so that a
 * backdated post is named after its own date. A date/time is read in UTC, or in the browser’s time
 * zone with the `timezone` slug option set to `local`, while a date-only value is read as written.
 * As the slug is only filled for a new entry, changing the date later doesn’t rename the file.
 * @param {EntryDraft} draft Entry draft.
 * @param {FlattenedEntryContent} [values] Values of the default locale, if already worked out.
 * @returns {Record<string, string> | undefined} Date/time parts, or `undefined` if the collection
 * has no such field or it’s empty, in which case the time of the save is used.
 * @see https://github.com/decaporg/decap-website/pull/183
 */
export const getEntryDateTimeParts = (draft, values) => {
  const { collection, collectionFile } = draft;

  const {
    fields,
    _i18n: { defaultLocale },
  } = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  return getContentDateTimeParts({
    fields,
    /**
     * Get the values going to be saved. A draft without a date field may not have any.
     * @returns {FlattenedEntryContent | undefined} Values.
     */
    getContent: () => values ?? getSlugValues(draft, defaultLocale),
    locale: defaultLocale,
  });
};

/**
 * Get the slug typed in the slug editor of the given locale, or the one shared by every locale.
 * @param {EntryDraft} draft Entry draft.
 * @param {string} locale Locale.
 * @returns {string | undefined} Slug.
 */
const getCurrentSlug = ({ currentSlugs }, locale) => currentSlugs?.[locale] ?? currentSlugs?._;

/**
 * Get base options for {@link fillTemplate}.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @returns {FillTemplateOptions} Options.
 */
export const getFillSlugOptions = ({ draft }) => {
  const { collection, collectionFile, files, isIndexFile } = draft;

  const {
    _i18n: { defaultLocale },
  } = collectionFile ?? collection;

  const values = getSlugValues(draft, defaultLocale);

  return {
    collection: /** @type {InternalEntryCollection} */ (collection),
    content: {
      ...resolveBlobURLs(values, files),
      // Slug candidate for the default locale
      _slug: getCurrentSlug(draft, defaultLocale),
    },
    locale: defaultLocale,
    dateTimeParts: getEntryDateTimeParts(draft, values),
    isIndexFile,
    randomValues: getRandomValues(draft),
  };
};

/**
 * Check whether a slug is typed in the slug editor of the given locale.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.locale Locale.
 * @returns {boolean} Result.
 */
const hasTypedSlug = ({ draft, locale }) => {
  const editorValue = getCurrentSlug(draft, locale);

  return !!draft.slugEditor[locale] && !!editorValue?.trim();
};

/**
 * Get the slug template to fill for a new entry in the given locale. A slug editor filled in by the
 * user takes over from the configured template, unless the template itself takes the slug from the
 * slug editor.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.locale Locale.
 * @param {boolean} [args.templateOnly] Whether to ignore a filled-in slug editor, to get the slug
 * the template fills.
 * @returns {string} Slug template, e.g. `{{title}}`. An empty string for a non-entry collection,
 * whose entry slug is the file name.
 */
export const getSlugTemplate = ({ draft, locale, templateOnly = false }) => {
  const { collection } = draft;

  if (collection._type !== 'entry') {
    return '';
  }

  const { template, editorRequired } = getSlugOptions(collection);

  if (!templateOnly && !editorRequired && hasTypedSlug({ draft, locale })) {
    return SLUG_EDITOR_TAG;
  }

  return template;
};

/**
 * Check whether a new entry’s slug in the given locale is numbered automatically, which is when
 * the collection’s slug has the `auto_increment` option and no slug is typed in the slug editor.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.locale Locale.
 * @param {boolean} [args.templateOnly] Whether to ignore a filled-in slug editor, to get the slug
 * the entry is given without it.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/1072
 */
export const isSlugAutoNumbered = ({ draft, locale, templateOnly = false }) => {
  const { collection } = draft;

  if (collection._type !== 'entry' || !getSlugOptions(collection).autoIncrement) {
    return false;
  }

  return templateOnly || !hasTypedSlug({ draft, locale });
};

/**
 * Get the slug a new entry is given in a collection whose slug is numbered automatically: the
 * integer after the highest one among the slugs of the entries stored in the collection folder, in
 * any locale, as the other locales share the number, starting from `1`. In a collection with nested
 * entries, the last segment of an entry’s sub path counts, leaving out the file name every entry
 * shares in the `subfolders` mode, e.g. `index`. The entries still in a pull request count too,
 * including the new ones riding along in the pull request of an entry of another collection, as do
 * the entries created from a Relation field that are saved along with the entry being edited. Like
 * the `auto_increment` option of a Number field, it’s worked out again at save time, so two entries
 * created at the same time can’t take the same number.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {PendingEntry[]} [args.pendingEntries] Entries that aren’t in the collection yet. Default:
 * the draft’s own pending entries.
 * @returns {string} Slug.
 * @see https://github.com/sveltia/sveltia-cms/issues/1072
 */
export const getNextSlugNumber = ({ draft, pendingEntries = draft.pendingEntries }) => {
  const { collection, collectionName } = draft;

  const max = [
    ...getEntriesInCollectionFolder(collectionName),
    ...getPullRequestEntries(collectionName),
    ...getOrphanedCompanionEntries(collectionName),
    ...pendingEntries
      .filter((pendingEntry) => pendingEntry.collectionName === collectionName)
      .map(({ entry }) => entry),
  ]
    .flatMap(({ slug, locales }) => [
      slug,
      ...Object.values(locales).map((content) => content.slug),
    ])
    .reduce((result, slug) => {
      const name = getBaseName(stripIndexFileName(collection, slug));

      return isNumeric(name) ? Math.max(result, Number(name)) : result;
    }, 0);

  return String(max + 1);
};

/**
 * Get the localized slug for the given locale.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.locale Locale.
 * @param {string[]} args.localizingKeyPaths List of key paths that the value will be localized.
 * @param {string} args.defaultLocaleSlug Default locale’s entry slug, which a numbered slug shares.
 * @param {boolean} [args.templateOnly] See {@link getSlugTemplate}.
 * @param {Map<InternalLocaleCode, string>} [args.numberedSlugs] See {@link getSlugs}.
 * @param {FillTemplateOptions} [args.fillSlugOptions] Result of {@link getFillSlugOptions}, if
 * already worked out.
 * @returns {string} Localized slug.
 */
export const getLocalizedSlug = ({
  draft,
  locale,
  localizingKeyPaths,
  defaultLocaleSlug,
  templateOnly = false,
  numberedSlugs = undefined,
  fillSlugOptions = undefined,
}) => {
  const { isNew, originalLocales, files } = draft;
  const _slug = getCurrentSlug(draft, locale);

  // When creating a new entry or enabling a locale for an existing entry, we need to fill the slug
  // template to generate the initial slug for the new locale. For other cases, we keep the existing
  // slug to avoid changing URLs unexpectedly.
  if (isNew || !originalLocales[locale]) {
    // Every locale shares the number given to the default locale, unless a slug is typed in. The
    // slug of an existing entry in a collection with nested entries is its sub path, of which the
    // number is the last segment, as a filled template would be
    if (isSlugAutoNumbered({ draft, locale, templateOnly })) {
      return getBaseName(defaultLocaleSlug);
    }

    const visibleValues = getSlugValues(draft, locale);
    // The entry’s date and random values are shared by every locale
    const options = fillSlugOptions ?? getFillSlugOptions({ draft });

    return fillTemplate(getSlugTemplate({ draft, locale, templateOnly }), {
      ...options,
      locale,
      dirPath: getSlugDirPath(draft, locale),
      numberedSlugs,
      content: {
        // Merge the default locale content and localized content. A field that isn’t localized
        // only exists in the default locale, so its value is kept from there
        ...options.content,
        ...resolveBlobURLs(
          Object.fromEntries(
            localizingKeyPaths
              .map((keyPath) => [keyPath, visibleValues?.[keyPath]])
              .filter(([, value]) => value !== undefined),
          ),
          files,
        ),
        // Slug candidate for the current locale
        _slug,
      },
    });
  }

  return /** @type {string} */ (_slug);
};

/**
 * Get the localized slug map. This only applies when the i18n structure is multiple files or
 * folders, and the slug template contains the `localize` flag, e.g. `{{title | localize}}`.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.defaultLocaleSlug Default locale’s entry slug.
 * @param {boolean} [args.templateOnly] See {@link getSlugTemplate}.
 * @param {Map<InternalLocaleCode, string>} [args.numberedSlugs] See {@link getSlugs}.
 * @param {FillTemplateOptions} [args.fillSlugOptions] See {@link getLocalizedSlug}.
 * @returns {LocaleSlugMap | undefined} Localized slug map.
 */
export const getLocalizedSlugs = ({
  draft,
  defaultLocaleSlug,
  templateOnly = false,
  numberedSlugs = undefined,
  fillSlugOptions = undefined,
}) => {
  const { collection, collectionFile, currentLocales } = draft;

  const {
    _i18n: { defaultLocale },
  } = collectionFile ?? collection;

  // A file/singleton collection has no slug template, so there is nothing to localize
  if (collectionFile || !hasLocalizedSlugs(collection)) {
    return undefined;
  }

  /**
   * List of key paths that the value will be localized.
   */
  const localizingKeyPaths = getLocalizingKeyPaths(
    /** @type {InternalEntryCollection} */ (collection),
  );

  return Object.fromEntries(
    Object.entries(currentLocales).map(([locale]) => {
      const slug =
        locale === defaultLocale
          ? defaultLocaleSlug
          : getLocalizedSlug({
              draft,
              locale,
              localizingKeyPaths,
              defaultLocaleSlug,
              templateOnly,
              numberedSlugs,
              fillSlugOptions,
            });

      return [locale, slug];
    }),
  );
};

/**
 * Get the canonical slug to be added to the content of each file when the slug is localized. It
 * helps Sveltia CMS and some frameworks to link localized files. The default property name is
 * `translationKey` used in Hugo’s multilingual support, and the default value is the default
 * locale’s slug.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.defaultLocaleSlug Default locale’s entry slug.
 * @param {LocaleSlugMap | undefined} args.localizedSlugs Localized slug map.
 * @param {FillTemplateOptions} args.fillSlugOptions Arguments for {@link fillTemplate}.
 * @returns {string | undefined} Canonical slug.
 * @see https://sveltiacms.app/docs/i18n/slugs#localizing-entry-slugs
 * @see https://gohugo.io/content-management/multilingual/#bypassing-default-linking
 */
export const getCanonicalSlug = ({ draft, defaultLocaleSlug, localizedSlugs, fillSlugOptions }) => {
  if (!localizedSlugs) {
    return undefined;
  }

  const { collection, collectionFile } = draft;

  const {
    _i18n: {
      canonicalSlug: { value: canonicalSlugTemplate },
    },
  } = collectionFile ?? collection;

  return fillCanonicalSlug({
    template: canonicalSlugTemplate,
    slug: defaultLocaleSlug,
    options: fillSlugOptions,
  });
};

/**
 * Determine entry slugs.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {boolean} [args.templateOnly] Whether to ignore a filled-in slug editor, to get the slugs
 * the template fills for a new entry.
 * @param {PendingEntry[]} [args.pendingEntries] Entries that aren’t in the collection yet, which a
 * numbered slug comes after. Default: the draft’s own pending entries.
 * @param {Map<InternalLocaleCode, string>} [args.numberedSlugs] Map to record the slug the
 * template fills for a new entry in, for each locale where another entry uses it, so a number is
 * added to make it unique.
 * @returns {EntrySlugVariants} Slugs.
 */
export const getSlugs = ({
  draft,
  templateOnly = false,
  pendingEntries = undefined,
  numberedSlugs = undefined,
}) => {
  const { isNew, collection, collectionFile, fileName, isIndexFile } = draft;

  if (isIndexFile) {
    return {
      defaultLocaleSlug: /** @type {string} */ (getIndexFile(collection)?.name),
      localizedSlugs: undefined,
      canonicalSlug: undefined,
    };
  }

  const {
    _i18n: { defaultLocale },
  } = collectionFile ?? collection;

  const fillSlugOptions = getFillSlugOptions({ draft });

  /**
   * Get the slug of a new entry in the default locale.
   * @returns {string} Slug.
   */
  const getNewEntrySlug = () => {
    if (isSlugAutoNumbered({ draft, locale: defaultLocale, templateOnly })) {
      return getNextSlugNumber({ draft, pendingEntries });
    }

    return fillTemplate(getSlugTemplate({ draft, locale: defaultLocale, templateOnly }), {
      ...fillSlugOptions,
      dirPath: getSlugDirPath(draft),
      numberedSlugs,
    });
  };

  const defaultLocaleSlug =
    fileName ??
    (isNew ? getNewEntrySlug() : /** @type {string} */ (getCurrentSlug(draft, defaultLocale)));

  const localizedSlugs = getLocalizedSlugs({
    draft,
    defaultLocaleSlug,
    templateOnly,
    numberedSlugs,
    fillSlugOptions,
  });

  // With the `slug_field` option, every file is named after the default locale’s slug, so the
  // localized slugs are only for the URLs
  if (!collectionFile && getSlugKey({ collection })) {
    return {
      defaultLocaleSlug,
      localizedSlugs: undefined,
      canonicalSlug: undefined,
      urlSlugs: localizedSlugs,
    };
  }

  const canonicalSlug = getCanonicalSlug({
    draft,
    defaultLocaleSlug,
    localizedSlugs,
    fillSlugOptions,
  });

  return { defaultLocaleSlug, localizedSlugs, canonicalSlug };
};
