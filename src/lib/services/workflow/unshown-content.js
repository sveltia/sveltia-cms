/*
 * Content of an entry file that makes no part of an entry, so the Review dialog can’t show it,
 * while a site generator may well render it. With the `single_file` i18n structure, that’s whatever
 * isn’t under a locale, including any text below the front matter; with `single_file_default_root`,
 * a value under another locale that isn’t an object; in any YAML file, everything if it’s tagged as
 * a set or an ordered map as a whole; and in a file storing all the entries of an entry collection,
 * an item that makes no entry. A save of the CMS drops all but the last, as it writes the locales
 * of the entry and nothing else. It does keep such an item, but a pull request can’t hold the
 * entries of a published file of that kind: its collection can’t use a workflow, and one added from
 * a Relation field is only accepted in a new file. The rewrites of other entries, which are
 * compared byte for byte, aren’t checked here.
 */

import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { getEntryFields } from '$lib/services/contents/collection/entries/field-holder';
import { isCollectionIndexFilePath } from '$lib/services/contents/collection/entries/index-file';
import { resolveCollectionAndFile } from '$lib/services/contents/collection/files';
import { hasRootField } from '$lib/services/contents/entry/fields';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { hasCustomParser, parseEntryFile } from '$lib/services/contents/file/parse';
import { createArrayItemEntry } from '$lib/services/contents/file/process';
import { isPlainObject } from '$lib/services/utils/object';

/**
 * @import {
 * BaseEntryListItem,
 * InternalCollection,
 * InternalEntryCollection,
 * InternalI18nOptions,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Collection, and collection file, of an entry file.
 * @typedef {object} EntryFileFolder
 * @property {string} collectionName Collection name.
 * @property {string} [fileName] Collection file name.
 */

/**
 * Get the collection of each entry file a pull request is shown to hold: those of the entry, the
 * entries of other collections riding along with it, and its companion files.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {Map<string, EntryFileFolder>} Collection, and collection file, keyed by path.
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
 * Check whether the given parsed content, of a file or an item of a file holding all the entries,
 * has anything that isn’t read into one of the locales.
 * @param {any} content Parsed content.
 * @param {InternalI18nOptions} i18n I18n configuration of the collection or collection file.
 * @param {Field[]} fields Fields of the entry.
 * @returns {boolean} Result. `false` unless all the locales are held in the same content.
 */
export const hasContentOutsideLocales = (content, i18n, fields) => {
  const { i18nEnabled, allLocales, defaultLocale, structureMap } = i18n;
  const { i18nSingleFile, i18nSingleFileDefaultRoot } = structureMap ?? {};

  if (!i18nEnabled || !(i18nSingleFile || i18nSingleFileDefaultRoot) || !isPlainObject(content)) {
    return false;
  }

  // The value of a top-level List field is an array, but only an object is read from another locale
  // with `single_file_default_root`
  const rootList = !i18nSingleFileDefaultRoot && hasRootField(fields, 'list');

  return Object.entries(content).some(([key, value]) => {
    // The parser adds an empty body to front matter with no text below it
    if (value === undefined || value === null || value === '') {
      return false;
    }

    // With `single_file_default_root`, everything but the other locales belongs to the default one
    if (i18nSingleFileDefaultRoot && (key === defaultLocale || !allLocales.includes(key))) {
      return false;
    }

    if (!allLocales.includes(key)) {
      return true;
    }

    // A locale is only read from an object, or from the array of a top-level List field
    return !isPlainObject(value) && !(Array.isArray(value) && (rootList || !value.length));
  });
};

/**
 * Check whether the given items of a file holding all the entries of an entry collection have
 * content the CMS can’t show: an item that makes no entry, or one with content outside the locales.
 * @param {object} args Arguments.
 * @param {InternalEntryCollection} args.collection Collection.
 * @param {string} args.path File path.
 * @param {any[]} args.items Items of the file.
 * @returns {boolean} Result.
 */
export const hasUnshownItem = ({ collection, path, items }) =>
  items.some(
    (item, index) =>
      !createArrayItemEntry({ collection, item, index, path }) ||
      hasContentOutsideLocales(item, collection._i18n, /** @type {Field[]} */ (collection.fields)),
  );

/**
 * Check whether the given entry file has content the CMS can’t show. A file that can’t be parsed,
 * or has no text, e.g. a binary one, is taken to have it, as nothing tells what it holds.
 * @param {object} args Arguments.
 * @param {string} args.path File path.
 * @param {string | undefined} args.text File content.
 * @param {EntryFileFolder} args.folder Collection, and collection file, of the file.
 * @returns {Promise<boolean>} Result.
 */
export const hasUnshownContent = async ({ path, text, folder }) => {
  const resolved = resolveCollectionAndFile(folder.collectionName, folder.fileName);
  const { collection, collectionFile } = /** @type {NonNullable<typeof resolved>} */ (resolved);
  const config = collectionFile ?? /** @type {InternalCollection} */ (collection);
  const { i18nEnabled, structureMap } = config._i18n;
  const arrayFile = !collectionFile && collection._type === 'entry' && !!collection._file.arrayFile;

  const oneFile =
    i18nEnabled && (structureMap.i18nSingleFile || structureMap.i18nSingleFileDefaultRoot);

  const file = /** @type {BaseEntryListItem} */ ({
    ...toFileListItem(path, { text }),
    type: 'entry',
    folder,
  });

  // What a custom parser adds to every file can’t be told from what’s in it
  if (!arrayFile && hasCustomParser(file)) {
    return false;
  }

  // A file of another structure that can’t be read makes no part of an entry, so it’s left to the
  // other checks
  const unreadable = arrayFile || !!oneFile;

  if (text === undefined) {
    return unreadable;
  }

  /** @type {any} */
  let content;

  try {
    content = await parseEntryFile(file, { detached: true });
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return unreadable;
  }

  // No property is read from a `Set` or `Map`, made by a `!!set` or `!!omap` tag on a whole YAML
  // file, whatever the structure
  if (content instanceof Set || content instanceof Map) {
    return true;
  }

  if (!arrayFile) {
    const fields = getEntryFields({
      collection,
      collectionFile,
      isIndexFile: !collectionFile && isCollectionIndexFilePath(collection, path),
    });

    return hasContentOutsideLocales(content, config._i18n, fields);
  }

  return (
    !Array.isArray(content) ||
    hasUnshownItem({
      collection: /** @type {InternalEntryCollection} */ (collection),
      path,
      items: content,
    })
  );
};

/**
 * Find the entry files, among the given ones a pull request adds or changes, with content the CMS
 * can’t show. A file of an entry the pull request is known to hold without any text, which is a
 * binary one, is among them. Other files, e.g. assets, are left to the other checks.
 * @param {UnpublishedEntry} entry Unpublished entry, holding the files of the pull request.
 * @param {string[]} paths Paths of the files added or changed.
 * @returns {Promise<string[]>} Paths.
 */
export const findUnshownContentPaths = async (entry, paths) => {
  const folders = getEntryFileFolders(entry);
  const texts = new Map(entry.workflow.pullRequest.files.map(({ path, text }) => [path, text]));

  const results = await Promise.all(
    paths.map(async (path) => {
      const folder = folders.get(path);

      return folder &&
        texts.has(path) &&
        (await hasUnshownContent({ path, text: texts.get(path), folder }))
        ? [path]
        : [];
    }),
  );

  return results.flat();
};
