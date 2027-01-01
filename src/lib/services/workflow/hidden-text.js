/*
 * Text of an entry file that the CMS doesn’t read, so the Review dialog doesn’t show it, while a
 * site generator may well render it:
 * - when the front matter has a property named as the body field, the text below it is left out;
 * - with the `single_file` i18n structure, so is anything that isn’t under a locale, including any
 *   text below the front matter. With either single-file structure, so is a locale that holds no
 *   fields but, say, text or a list;
 * - a YAML document can hold characters that only some parsers take as line breaks, and read other
 *   data from;
 * - front matter that isn’t a map is dropped, and some generators end it earlier than the CMS does,
 *   or don’t find it below blank lines, and render what the CMS takes as comments;
 * - what some YAML tags give is taken as an empty object, and a `__proto__` property is dropped;
 * - an item of a List field with the `map_key_field` option can have a property named as the key,
 *   which the key replaces, and only the first of several images is read if the field takes one;
 * - a nested property named like an internal one of the editor is left out of the editor, and a
 *   save drops it.
 */

import { isObject } from '@sveltia/utils/object';

import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { getEntryFields } from '$lib/services/contents/collection/entries/field-holder';
import { isCollectionIndexFilePath } from '$lib/services/contents/collection/entries/index-file';
import { resolveCollectionAndFile } from '$lib/services/contents/collection/files';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { hasNestedInternalProp } from '$lib/services/contents/fields/internal-props';
import { hasCustomParser, parseDetachedFile } from '$lib/services/contents/file/parse';
import {
  losesRawContent,
  normalizeDefaultRootContent,
  transformRawContent,
} from '$lib/services/contents/file/process';
import { usesSingleFileStructure } from '$lib/services/contents/i18n/config';
import { isPlainObject } from '$lib/services/utils/object';

/**
 * @import {
 * BaseEntryListItem,
 * InternalCollection,
 * InternalCollectionFile,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 */

/**
 * Get the collection of each entry file a pull request is shown to hold: those of the entry, the
 * entries of other collections riding along with it, and its companion files.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Map<string, { collectionName: string, fileName?: string }>} Collection, and collection
 * file, keyed by path.
 */
const getEntryFileFolders = (entry) => {
  const { collectionName, fileName, companions = [], companionFiles = [] } = entry.workflow;

  const files = [
    ...companionFiles.flatMap((version) =>
      version.entry ? [{ collectionName: version.collectionName, entry: version.entry }] : [],
    ),
    ...companions,
    { collectionName, fileName, entry },
  ];

  return new Map(
    files.flatMap(({ entry: file, ...folder }) =>
      getEntryPaths(file).map((path) => [path, folder]),
    ),
  );
};

/**
 * Get the configuration of the collection or collection file the given entry file belongs to.
 * @param {BaseEntryListItem} file Entry file that has been parsed, which requires the collection.
 * @returns {{ collection: InternalCollection, collectionFile?: InternalCollectionFile,
 * i18n: InternalCollection['_i18n'] }} Collection, collection file and i18n configuration.
 */
const getFileCollection = (file) => {
  const { collectionName, fileName } = file.folder;

  const { collection, collectionFile } =
    /** @type {{ collection: InternalCollection, collectionFile?: InternalCollectionFile }} */ (
      resolveCollectionAndFile(collectionName, fileName)
    );

  return { collection, collectionFile, i18n: (collectionFile ?? collection)._i18n };
};

/**
 * Check whether the given content of a file with the `single_file` i18n structure has anything that
 * isn’t under one of the locales, which the CMS never writes. What a custom parser adds can’t be
 * told from what’s in the file, so it’s let through.
 * @param {BaseEntryListItem} file Entry file.
 * @param {any} content Parsed content.
 * @returns {boolean} Result.
 */
const hasContentOutsideLocales = (file, content) => {
  const { i18nEnabled, allLocales, structureMap } = getFileCollection(file).i18n;

  if (!i18nEnabled || !structureMap.i18nSingleFile || !isObject(content) || hasCustomParser(file)) {
    return false;
  }

  // The parser adds an empty body to front matter with no text below it. A stub without a value,
  // e.g. that of a locale turned off since, has nothing to show either
  return Object.entries(content).some(
    ([key, value]) => !allLocales.includes(key) && (value ?? '') !== '',
  );
};

/**
 * Get what the content of a file is arranged with for the diff, so that it can be told what’s shown
 * of it.
 * @param {BaseEntryListItem} file Entry file.
 * @param {any} content Parsed content.
 * @returns {Parameters<typeof transformRawContent>} Arguments for {@link transformRawContent}.
 */
const getTransformArgs = (file, content) => {
  const { collection, collectionFile, i18n } = getFileCollection(file);
  const { allLocales, defaultLocale, structureMap } = i18n;
  const isIndexFile = !collectionFile && isCollectionIndexFilePath(collection, file.path);

  const rawContent = structureMap.i18nSingleFileDefaultRoot
    ? normalizeDefaultRootContent(content, allLocales, defaultLocale)
    : content;

  return [
    /** @type {any} */ (rawContent),
    getEntryFields({ collection, collectionFile, isIndexFile }),
    usesSingleFileStructure(structureMap),
  ];
};

/**
 * Check whether the given content of a file with a single-file i18n structure has a locale that
 * holds something other than fields, such as text or a list, which the CMS drops. One without any
 * value, e.g. an empty `fr:` stub, has nothing to show, so it’s let through.
 * @param {BaseEntryListItem} file Entry file.
 * @param {any} content Parsed content.
 * @param {Record<string, any>} arrangedContent Content arranged for the diff.
 * @returns {boolean} Result.
 */
const hasDroppedLocale = (file, content, arrangedContent) => {
  const { allLocales, structureMap } = getFileCollection(file).i18n;

  return (
    usesSingleFileStructure(structureMap) &&
    isObject(content) &&
    allLocales.some((locale) => {
      const value = content[locale];
      const isEmpty = (value ?? '') === '' || (Array.isArray(value) && !value.length);

      return !isEmpty && !isPlainObject(arrangedContent[locale]);
    })
  );
};

/**
 * Check whether the given content has data at any depth that no key path leads to, so the diff
 * can’t tell what’s in it: a value the YAML parser makes of a tag like `!!binary` or
 * `!!set`, which is neither a list nor a plain object, or a property named `__proto__`. The CMS
 * never writes either. A date is fine, as it’s shown as text.
 * @param {any} content Parsed content.
 * @returns {boolean} Result.
 */
const hasOpaqueData = (content) => {
  // Each object is only searched once, as YAML aliases can repeat one
  const searched = new Set();

  /**
   * Search a value and everything in it.
   * @param {any} value Value.
   * @returns {boolean} Whether such data is found.
   */
  const search = (value) => {
    if (
      value === null ||
      typeof value !== 'object' ||
      value instanceof Date ||
      searched.has(value)
    ) {
      return false;
    }

    searched.add(value);

    return (
      (!Array.isArray(value) && !isPlainObject(value)) ||
      Object.entries(value).some(([key, child]) => key === '__proto__' || search(child))
    );
  };

  return search(content);
};

/**
 * Check whether the given content has anything that’s left out of the diff or the editor, although
 * it’s where the CMS reads it from: a locale without fields, a value lost while it’s converted for
 * the editor, data no key path leads to, or a nested property named like an internal one of the
 * editor. The top-level properties of each locale are shown, so they’re told from nested ones,
 * including those of a top-level List or KeyValue field. What a custom parser adds can’t be told
 * from what’s in the file, and it may well add such properties, so it’s let through, as with
 * content outside the locales.
 * @param {BaseEntryListItem} file Entry file.
 * @param {any} content Parsed content.
 * @returns {boolean} Result.
 */
export const leavesOutContent = (file, content) => {
  if (hasCustomParser(file)) {
    return false;
  }

  if (hasOpaqueData(content)) {
    return true;
  }

  const transformArgs = getTransformArgs(file, content);
  // Content that isn’t in the expected shape makes no entry, which other checks refuse
  const arrangedContent = transformRawContent(...transformArgs) ?? {};
  const [, , singleFile] = transformArgs;
  const localizedContents = singleFile ? Object.values(arrangedContent) : [arrangedContent];

  return (
    losesRawContent(...transformArgs) ||
    hasDroppedLocale(file, content, arrangedContent) ||
    localizedContents.some(hasNestedInternalProp)
  );
};

/**
 * Check whether the given file has text the CMS doesn’t read. A file that can’t be parsed is taken
 * to have it, as nothing tells what it holds.
 * @param {BaseEntryListItem} file Entry file, with its text.
 * @returns {Promise<boolean>} Result.
 */
export const hasHiddenText = async (file) => {
  try {
    const { content, state } = await parseDetachedFile(file);

    return (
      !!state.hiddenBody ||
      !!state.ambiguousLines ||
      !!state.ambiguousFrontMatter ||
      hasContentOutsideLocales(file, content) ||
      leavesOutContent(file, content)
    );
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return true;
  }
};

/**
 * Find the entry files, among the given ones a pull request adds or changes, with text the CMS
 * doesn’t show. The files the CMS writes don’t have it, with two exceptions, and saving the file
 * again fixes both: a version before line breaks of YAML 1.1 were escaped may have left one in a
 * value, and a file saved before the configuration was changed may hold what’s no longer read, e.g.
 * several images for a field that takes one now. An entry file the pull request is known to hold
 * without any text, which is a binary one, is among them: the entry can be listed with the file as
 * published, e.g. after another of its files has been edited from a Relation field. Other files,
 * e.g. assets, are left to the other checks.
 * @param {UnpublishedEntry} entry Unpublished entry, holding the files of the pull request.
 * @param {string[]} paths Paths of the files added or changed.
 * @returns {Promise<Set<string>>} Paths.
 */
export const findHiddenTextPaths = async (entry, paths) => {
  const folders = getEntryFileFolders(entry);
  const texts = new Map(entry.workflow.pullRequest.files.map(({ path, text }) => [path, text]));

  const results = await Promise.all(
    paths.map(async (path) => {
      const folder = folders.get(path);

      if (!folder || !texts.has(path)) {
        return [];
      }

      const text = texts.get(path);

      if (text === undefined) {
        return [path];
      }

      const file = /** @type {BaseEntryListItem} */ ({
        ...toFileListItem(path, { text }),
        type: 'entry',
        folder,
      });

      return (await hasHiddenText(file)) ? [path] : [];
    }),
  );

  return new Set(results.flat());
};
