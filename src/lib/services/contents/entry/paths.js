import { stripSlashes } from '@sveltia/utils/string';

import {
  hasLocalePlaceholder,
  stripLocaleFolderPath,
} from '$lib/services/contents/i18n/placeholder';
import { getDirName, stripPathPrefix } from '$lib/services/utils/file';
import { isUnpublishedEntry } from '$lib/services/workflow/predicates';

/**
 * @import {
 * Entry,
 * FileConfig,
 * InternalCollectionFile,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * LocalizedEntry,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 */

/**
 * Get the locale to show an entry in when no locale is asked for: the default locale, or the first
 * locale the entry has if it doesn’t have the default one. A multi-file i18n entry can be missing
 * its default locale file, e.g. when only `hello.fr.md` exists.
 * @param {Record<InternalLocaleCode, any>} locales Locales of the entry, keyed by locale code.
 * @param {InternalLocaleCode} [defaultLocale] Default locale of the entry’s collection. Without it,
 * the first locale the entry has is used.
 * @returns {InternalLocaleCode | undefined} Locale, or `undefined` if there are no locales.
 */
export const getEntryDisplayLocale = (locales, defaultLocale) =>
  defaultLocale && locales[defaultLocale] ? defaultLocale : Object.keys(locales)[0];

/**
 * Get the given locale’s file of an entry. When no locale is given or the entry doesn’t have the
 * locale yet, falls back to the file of the locale the entry is listed in: the default locale’s
 * file if a default locale is given, or else the first file. A multi-file i18n entry can be missing
 * its default locale file, e.g. when only `hello.fr.md` exists, in which case another locale stands
 * in for it. See {@link getEntryDisplayLocale}.
 * @param {Entry | UnpublishedEntry} entry Entry.
 * @param {object} [options] Options.
 * @param {InternalLocaleCode} [options.locale] Locale.
 * @param {InternalLocaleCode} [options.defaultLocale] Default locale of the entry’s collection.
 * @returns {LocalizedEntry | undefined} Localized entry, including the file path and content, or
 * `undefined` if the entry has no files at all.
 */
export const getEntryLocaleFile = (entry, { locale, defaultLocale } = {}) =>
  (locale ? entry.locales[locale] : undefined) ??
  entry.locales[
    /** @type {InternalLocaleCode} */ (getEntryDisplayLocale(entry.locales, defaultLocale))
  ];

/**
 * List the distinct paths of the files an entry is made of. A single-file i18n entry lists the same
 * path under every locale.
 * @param {Entry | UnpublishedEntry} entry Entry.
 * @param {object} [options] Options.
 * @param {boolean} [options.includePrevious] Whether to also include the paths an unpublished entry
 * occupied before its pull request renamed it, which is where the published version still lives.
 * @returns {string[]} Paths.
 */
export const getEntryPaths = (entry, { includePrevious = false } = {}) => [
  ...new Set([
    ...Object.values(entry.locales).map(({ path }) => path),
    ...((includePrevious && isUnpublishedEntry(entry) && entry.workflow.previousPaths) || []),
  ]),
];

/**
 * List the paths an unpublished entry occupied before its pull request renamed it. Those of a pull
 * request read from the Git service cover every file of the collection it moves or deletes, e.g.
 * the entries under a nested one, so the paths moved to another entry’s file are left out. An entry
 * being deleted while still at its published paths has none, as those are of everything deleted;
 * one renamed before being deleted keeps the paths it was published at.
 * @param {Entry | UnpublishedEntry} entry Entry.
 * @returns {string[]} Paths.
 */
export const getOwnPreviousPaths = (entry) => {
  if (!isUnpublishedEntry(entry)) {
    return [];
  }

  const {
    status,
    previousPaths = [],
    pullRequest,
  } = /** @type {UnpublishedEntry} */ (entry).workflow;

  const paths = getEntryPaths(entry);

  if (status === 'pending_deletion' && paths.every((path) => previousPaths.includes(path))) {
    return [];
  }

  const movedElsewhere = new Set(
    (pullRequest?.files ?? []).flatMap(({ path, previousPath }) =>
      previousPath && !paths.includes(path) ? [previousPath] : [],
    ),
  );

  return previousPaths.filter((path) => !movedElsewhere.has(path));
};

/**
 * List the paths of the published files of an unpublished entry whose pull request has renamed or
 * removed some of them: the previous paths, along with the current ones it hasn’t renamed, e.g.
 * those of the other locales when one localized slug is edited.
 * @param {Entry | UnpublishedEntry} entry Entry.
 * @returns {string[]} Paths, or an empty list if the entry has no previous paths.
 */
export const getPublishedPaths = (entry) => {
  const previousPaths = getOwnPreviousPaths(entry);

  if (!previousPaths.length) {
    return [];
  }

  const { pullRequest } = /** @type {UnpublishedEntry} */ (entry).workflow;

  const renamed = new Set(
    (pullRequest?.files ?? []).flatMap(({ path, previousPath }) => (previousPath ? [path] : [])),
  );

  return [
    ...new Set([...previousPaths, ...getEntryPaths(entry).filter((path) => !renamed.has(path))]),
  ];
};

/**
 * Get the sub path of a file within the collection folder.
 * @param {object} args Arguments.
 * @param {InternalEntryCollection | InternalCollectionFile} args.collection Entry collection, or
 * the collection file for a file/singleton collection, which is what holds the file configuration
 * in that case.
 * @param {string} args.path File path.
 * @param {string} args.fallback Sub path to fall back to if the path can’t be parsed.
 * @returns {string} Sub path.
 */
export const getFileSubPath = ({ collection: { _file }, path, fallback }) =>
  _file.fullPathRegEx ? (path.match(_file.fullPathRegEx)?.groups?.subPath ?? fallback) : fallback;

/**
 * Get the folder an entry file is stored in, relative to the collection folder, which is what the
 * `{{dirname}}` template tag stands for. The locale folder added by the `multiple_folders` and
 * `multiple_root_folders` i18n structures, or by the `{{locale}}` placeholder in the `folder`
 * option, isn’t part of it, so the value is the same for every locale of an entry. The collection’s
 * entry path matcher knows where the locale folder goes, and whether the default locale is omitted
 * from the path, so the folder is taken from the sub path it captures. A path the matcher doesn’t
 * cover, like a file collection’s, falls back to removing the base path from the start.
 * @param {string} entryPath Entry file path, e.g. `content/posts/en/2024/hello.md`.
 * @param {Pick<FileConfig, 'basePath' | 'fullPathRegEx'>} [fileConfig] Entry collection’s file
 * configuration: the normalized `folder` option and the entry path matcher.
 * @returns {string} Folder path, e.g. `2024`, or an empty string if the entry is right under the
 * collection folder.
 */
export const getEntryDirName = (entryPath, { basePath, fullPathRegEx } = {}) => {
  const subPath = fullPathRegEx ? entryPath.match(fullPathRegEx)?.groups?.subPath : undefined;

  if (subPath !== undefined) {
    return getDirName(subPath);
  }

  const _basePath = stripSlashes(basePath ?? '');

  // The placeholder stands for any locale folder, or none if the default locale is omitted
  return getDirName(
    hasLocalePlaceholder(_basePath)
      ? stripLocaleFolderPath(entryPath, _basePath)
      : stripPathPrefix(entryPath, _basePath),
  );
};
