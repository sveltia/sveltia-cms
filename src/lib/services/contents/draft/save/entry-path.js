import { stripSlashes } from '@sveltia/utils/string';

import { fillTemplate } from '$lib/services/common/template';
import { getIndexFile } from '$lib/services/contents/collection/entries/index-file';
import {
  getEntryDirPath,
  getSharedEntryFileName,
  usesCustomEntryPath,
} from '$lib/services/contents/collection/nested';
import { getOwnFolderName, localizeDirPath } from '$lib/services/contents/collection/nested/i18n';
import {
  addTemplateFolders,
  getNestedPathTemplate,
  getTemplateParentPath,
} from '$lib/services/contents/collection/nested/template';
import { isArrayFileCollection } from '$lib/services/contents/collection/predicates';
import { hasLocalizedSlugs } from '$lib/services/contents/collection/slug';
import { getVisibleValues } from '$lib/services/contents/draft/conditions';
import {
  getChosenDirPath,
  getEntryDateTimeParts,
  getRandomValues,
  getSlugDirPath,
  getSlugs,
  isExistingNestedFile,
} from '$lib/services/contents/draft/slugs';
import { getSlugKey, setUrlSlug } from '$lib/services/contents/entry/slug-key';
import { resolveFileConfig } from '$lib/services/contents/file/config';
import { getLocalePath } from '$lib/services/contents/i18n';
import { buildPathByStructure } from '$lib/services/contents/i18n/structure-path';
import { createPath, getBaseName } from '$lib/services/utils/file';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 */

/**
 * Fill the collection’s `path` option for the draft. The template is filled with the default
 * locale’s values, as the default locale, so that every locale, and every call for the same draft,
 * e.g. for the entry file and for its entry-relative assets, gets the same random values for tags
 * like `{{uuid_short}}`.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.template Normalized `path` collection option.
 * @param {string} args.slug Entry slug in the locale.
 * @returns {string} Sub path.
 */
const fillSubPathTemplate = ({ draft, template, slug }) => {
  const { collection } = draft;
  const { defaultLocale } = collection._i18n;

  return fillTemplate(template, {
    collection: /** @type {InternalEntryCollection} */ (collection),
    locale: defaultLocale,
    content: getVisibleValues(draft, defaultLocale),
    currentSlug: slug,
    dateTimeParts: getEntryDateTimeParts(draft),
    randomValues: getRandomValues(draft),
  });
};

/**
 * Get the folder to hold the own folder of an existing entry moved to the picked folder, adding the
 * folders the collection’s `path` option needs that the picked one lacks.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft of an entry that owns a folder.
 * @param {string} args.dirPath Folder picked, without leading and trailing slashes.
 * @param {string} args.ownFolderName Name of the entry’s own folder.
 * @returns {string} Folder path.
 */
export const getMoveDestination = ({ draft, dirPath, ownFolderName }) => {
  const template = getNestedPathTemplate(draft.collection)?.template;

  if (!template) {
    return dirPath;
  }

  const { subPath } = /** @type {Entry} */ (draft.originalEntry);

  return addTemplateFolders({
    dirPath,
    template,
    originalDirPath: getEntryDirPath(getEntryDirPath(subPath)),
    /**
     * Fill the template for the entry, whose slug is its folder name.
     * @returns {string} Sub path.
     */
    fill: () => fillSubPathTemplate({ draft, template, slug: ownFolderName }),
  });
};

/**
 * Build the sub path of a new entry in a collection where every entry shares one file name, so a
 * folder is what makes an entry. The entry therefore gets a folder of its own within the folder the
 * path editor points at, laid out by the collection’s `path` option if it can be, or else named
 * after the slug.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.slug Entry slug in the locale.
 * @param {string} args.indexFileName File name shared by every entry in the collection.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @returns {string} Sub path without a file extension.
 */
const buildNewEntryPath = ({ draft, slug, indexFileName, locale }) => {
  const { collection, currentPath, pathPicked } = draft;
  const template = getNestedPathTemplate(collection)?.template;

  if (!template) {
    return createPath([getChosenDirPath(draft, locale), slug, indexFileName]);
  }

  const filledPath = fillSubPathTemplate({ draft, template, slug });

  const parentPath = getTemplateParentPath({
    collection,
    // The path editor is in use, so the folder is set
    dirPath: stripSlashes(/** @type {string} */ (currentPath)),
    template,
    filledPath,
    picked: pathPicked,
  });

  // The template can add a folder that belongs to an entry, so it’s localized as well
  const dirPath = localizeDirPath({
    collection,
    dirPath: createPath([parentPath, getEntryDirPath(getEntryDirPath(filledPath))]),
    locale,
  });

  return createPath([dirPath, getOwnFolderName(filledPath), indexFileName]);
};

/**
 * Build the entry’s sub path from the folder chosen with the path editor. The file name within the
 * folder is either the one shared by every entry in the collection, as configured with the
 * `meta.path.index_file` option, or the entry’s own file name: the slug for a new entry, or the
 * existing file name for an entry that’s only being moved. With a shared file name, the chosen
 * folder is where a new entry is created rather than the entry’s own folder, which is named after
 * the slug, unless the collection’s `path` option lays out the folders below the chosen one. A
 * folder that was only preselected, being the one the user was browsing, can already include some
 * of those folders, which aren’t added twice; a folder picked by hand is used as is.
 *
 * The folder is chosen once, in the default locale. When the slugs are localized, so are the
 * folders named after them, and each locale’s file goes below the localized folder chain, in a
 * folder named after the localized slug.
 *
 * An entry with a file name of its own can be renamed as well as moved: the file name is the last
 * segment of its slug, once that has been edited.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.slug Entry slug in the locale. For an existing entry in a collection with
 * nested entries, that’s the entry’s sub path in the locale.
 * @param {string | undefined} args.indexFileName File name shared by every entry in the collection,
 * if any.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @returns {string} Sub path without a file extension.
 * @see https://github.com/sveltia/sveltia-cms/issues/962
 */
export const buildCustomEntryPath = ({ draft, slug, indexFileName, locale }) => {
  const { collection, isNew, originalEntry, originalSlugs, currentPath } = draft;
  const dirPath = stripSlashes(currentPath ?? '');
  const localized = locale !== collection._i18n.defaultLocale && hasLocalizedSlugs(collection);

  if (indexFileName) {
    if (isNew) {
      return buildNewEntryPath({ draft, slug, indexFileName, locale });
    }

    // An existing entry already has a folder of its own, and the editor points at it. In another
    // locale, the folder goes by the name in the localized slug; a locale that has just been
    // enabled has a bare slug, so its folder is named as it would be for a new entry
    const parentPath = localizeDirPath({ collection, dirPath: getEntryDirPath(dirPath), locale });
    let ownFolderName = localized ? getOwnFolderName(slug) : getBaseName(dirPath);

    if (localized && !ownFolderName) {
      const template = getNestedPathTemplate(collection)?.template;

      ownFolderName =
        (template && getOwnFolderName(fillSubPathTemplate({ draft, template, slug }))) || slug;
    }

    return createPath([parentPath, ownFolderName, indexFileName]);
  }

  // The sub path already has the locale and the file extension stripped off. A locale that has just
  // been enabled keeps its localized slug, or it would be saved under the default locale’s name
  const originalSubPath =
    originalEntry?.locales[locale]?.slug ?? (localized ? undefined : originalEntry?.subPath);

  // The slug of an existing entry is its sub path, whose last segment is the file name. It’s shared
  // by every locale unless the slugs are localized, so all the files are renamed together
  const slugLocale = localized ? locale : collection._i18n.defaultLocale;
  const renamed = !isNew && slug !== (originalSlugs?.[slugLocale] ?? originalSlugs?._);
  const fileName = getBaseName((!renamed && originalSubPath) || slug);

  // A slug filed as a bare name has been made unique within the same folder
  return createPath([getSlugDirPath(draft, locale) ?? getChosenDirPath(draft, locale), fileName]);
};

/**
 * Check whether an existing entry’s file in the given locale stays where it is. The path editor
 * decides where the entry goes, so the slug alone can’t tell whether the file has moved; but as
 * long as the folder is left as it was and the slug is unchanged, the file stays put, even if not
 * where a rebuild would put it, e.g. a locale stored under folders that weren’t localized at the
 * time. Without the path editor, an unchanged slug is enough.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {string} args.slug Entry slug in the locale.
 * @returns {boolean} Result. Always `false` for a new entry, which has no file yet.
 */
export const keepsOriginalPath = ({ draft, locale, slug }) => {
  const { originalEntry, originalPath, currentPath } = draft;

  // A partial entry, without the locales, can stand in for the original when a draft is only built
  // to be checked
  if (originalEntry?.locales?.[locale]?.slug !== slug) {
    return false;
  }

  if (!usesCustomEntryPath(draft)) {
    return true;
  }

  // The path editor is in use, so the folder is set
  return stripSlashes(originalPath ?? '') === stripSlashes(/** @type {string} */ (currentPath));
};

/**
 * Get the sub path of an existing entry’s file going by the given slug, for a locale of the entry
 * whose own file can’t be kept, typically one enabled after the entry was created. Unless the entry
 * is renamed, its files keep their slug, so the new file goes alongside them rather than where the
 * collection’s `path` option would put a new entry: the template can have tags that aren’t filled
 * the same way twice, like `{{year}}` without a date field, which takes the time of the save, or
 * `{{uuid_short}}`, while the localized files of an entry are linked by their shared sub path when
 * they’re read back. A renamed entry has no file going by the new slug, so the template is filled
 * again for every locale.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.slug Entry slug in the locale.
 * @param {RegExp} args.fullPathRegEx Regular expression matching the collection’s entry paths.
 * @returns {string | undefined} Sub path without the locale and file extension, or `undefined` if
 * no file of the entry has the slug.
 */
export const getKeptSubPath = ({ draft, slug, fullPathRegEx }) =>
  Object.values(draft.originalEntry?.locales ?? {})
    .filter((localizedEntry) => localizedEntry.slug === slug)
    .map(({ path }) => path.match(fullPathRegEx)?.groups?.subPath)
    .find((subPath) => !!subPath);

/**
 * Determine the file path for the given entry draft depending on the collection type, i18n config
 * and entry collection’s subpath.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {string} args.slug Entry slug.
 * @returns {string} Complete path, including the folder, slug, extension and possibly locale.
 * @see https://decapcms.org/docs/i18n/
 * @see https://sveltiacms.app/docs/i18n
 */
export const createEntryPath = ({ draft, locale, slug }) => {
  const { collection, collectionFile, originalEntry, isIndexFile } = draft;

  const {
    _i18n: { defaultLocale, structure, omitDefaultLocaleFromFilePath },
  } = collectionFile ?? collection;

  if (collectionFile) {
    const { _i18n, file } = collectionFile;

    return getLocalePath({ _i18n, locale, path: stripSlashes(file) });
  }

  // All the entries are stored in one file, which holds all the translations
  if (isArrayFileCollection(collection)) {
    return /** @type {string} */ (
      /** @type {InternalEntryCollection} */ (collection)._file.fullPath
    );
  }

  const entryCollection = /** @type {InternalEntryCollection} */ (collection);
  const indexFileName = getSharedEntryFileName(entryCollection);
  // A blank folder in the path editor means the entry goes where it would without the editor, so
  // the collection’s own `path` option and slug take over rather than the entry landing on a bare
  // index file in the collection folder
  // @see https://github.com/decaporg/decap-cms/issues/7094
  // A regular file among nested entries keeps its folder when it’s renamed, with or without the
  // editor, so the `path` option isn’t filled again
  const useCustomPath = usesCustomEntryPath(draft) || isExistingNestedFile(draft);

  if (keepsOriginalPath({ draft, locale, slug })) {
    return /** @type {Entry} */ (originalEntry).locales[locale].path;
  }

  // The index file can have an extension of its own
  const { basePath, subPath, extension, fullPathRegEx } = resolveFileConfig({
    collection: entryCollection,
    isIndexFile,
  });

  /**
   * Support entry collection’s subpath.
   * @see https://decapcms.org/docs/collection-folder/#folder-collections-path
   * @see https://decapcms.org/docs/collection-nested/
   * @see https://sveltiacms.app/docs/collections/entries/file-paths
   */
  let path = isIndexFile
    ? /** @type {string} */ (getIndexFile(entryCollection)?.name)
    : useCustomPath
      ? buildCustomEntryPath({ draft, slug, indexFileName, locale })
      : subPath
        ? // A locale enabled for an existing entry goes alongside the entry’s other files.
          // Otherwise the template is filled
          (getKeptSubPath({ draft, slug, fullPathRegEx: /** @type {RegExp} */ (fullPathRegEx) }) ??
          fillSubPathTemplate({ draft, template: subPath, slug }))
        : slug;

  // Remove extension from index file name if it already has one
  if (isIndexFile && path?.endsWith(`.${extension}`)) {
    path = path.slice(0, -extension.length - 1);
  }

  const pathString = buildPathByStructure({
    basePath: /** @type {string} */ (basePath),
    path,
    extension,
    locale,
    omitLocale: omitDefaultLocaleFromFilePath && locale === defaultLocale,
    structure,
  });

  // Remove unnecessary slashes in case `basePath` is empty
  return createPath(pathString.split('/'));
};

/**
 * Get the slug and file path the entry being edited would be saved with now in the given locale.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale code.
 * @returns {{ slug: string, path: string }} Slug and file path.
 */
export const getDraftEntryLocation = (draft, locale) => {
  const { defaultLocaleSlug, localizedSlugs } = getSlugs({ draft });
  const slug = localizedSlugs?.[locale] ?? defaultLocaleSlug;

  return { slug, path: createEntryPath({ draft, locale, slug }) };
};

/**
 * Set the slug the entry being edited has now in the given locale, in the property of the
 * `slug_field` option, so a page path filled from the content follows an edited slug.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {FlattenedEntryContent} args.content Content of the locale.
 * @returns {FlattenedEntryContent} Copy of the content with the property updated, or the content as
 * is for the default locale, or when the option isn’t in effect.
 */
export const applyDraftUrlSlug = ({ draft, locale, content }) => {
  const { collection, isIndexFile, defaultLocale } = draft;
  const slugKey = getSlugKey({ collection, isIndexFile });

  if (!slugKey || locale === defaultLocale) {
    return content;
  }

  const { defaultLocaleSlug, urlSlugs } = getSlugs({ draft });
  const copy = { ...content };

  setUrlSlug({ content: copy, slugKey, urlSlug: urlSlugs?.[locale], fileSlug: defaultLocaleSlug });

  return copy;
};
