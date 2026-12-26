/**
 * Entry list options for specific folders of a collection with nested entries, given with the
 * `nested.folders` option.
 */

import { stripSlashes } from '@sveltia/utils/string';

import {
  getNestedConfig,
  hasNestedEntries,
  isDescendantPath,
} from '$lib/services/contents/collection/nested';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { Entry, InternalCollection } from '$lib/types/private';
 */

/**
 * @typedef {object} FolderView
 * @property {string | undefined} key Path of the folder in `nested.folders` that the options come
 * from, which stands for the options: folders with the same key have the same ones. `undefined` if
 * no folder options apply.
 * @property {any} collection The collection with the options in place of its own.
 */

/**
 * Collection options that a folder can override.
 */
const OPTION_NAMES = ['summary', 'sortable_fields', 'view_filters', 'view_groups', 'table_columns'];
/**
 * Views of the folders each collection has options for, the deepest folder first.
 * @type {WeakMap<object, FolderView[]>}
 */
const viewCache = new WeakMap();
/**
 * The original collection of each merged copy, and the options the copy has from folders.
 * @type {WeakMap<object, { base: any, overrides: Record<string, any> }>}
 */
const origins = new WeakMap();

/**
 * Make the views of the folders a collection has options for. Malformed `nested.folders` items are
 * ignored; they are reported by the configuration validator.
 * @param {any} base Collection.
 * @returns {FolderView[]} Views, the deepest folder first.
 */
const createFolderViews = (base) => {
  const folders = base.nested?.folders;

  if (!Array.isArray(folders) || !hasNestedEntries(base)) {
    return [];
  }

  /** @type {Map<string, Record<string, any>>} */
  const optionMap = new Map();

  folders.forEach((folder) => {
    const path = typeof folder?.path === 'string' ? stripSlashes(folder.path) : '';
    const names = OPTION_NAMES.filter((name) => (folder?.[name] ?? undefined) !== undefined);

    if (path && names.length) {
      const options = Object.fromEntries(names.map((name) => [name, folder[name]]));

      optionMap.set(path, { ...optionMap.get(path), ...options });
    }
  });

  // A folder’s path is always longer than its ancestors’, so this puts the closest one last
  const items = [...optionMap].sort(([a], [b]) => a.length - b.length);

  return items
    .map(([key]) => {
      const overrides = Object.assign(
        {},
        ...items
          .filter(([path]) => isDescendantPath(path, `${key}/`))
          .map(([, options]) => options),
      );

      const collection = {
        ...base,
        ...overrides,
        // The folder’s columns also take precedence over the Static CMS alias
        ...(overrides.table_columns ? { summary_fields: undefined } : {}),
      };

      origins.set(collection, { base, overrides });

      return { key, collection };
    })
    .reverse();
};

/**
 * Get the view of a folder: the collection as it applies to the folder, with the options given for
 * the folder or its ancestors in `nested.folders` in place of the collection’s. The deepest folder
 * setting an option wins.
 * @param {InternalCollection} collection Collection, or a merged copy returned by this function.
 * @param {string} dirPath Folder path relative to the collection folder. An empty string for the
 * collection folder.
 * @returns {FolderView} View. Its collection is the original one if no option applies, or else the
 * same merged copy for every folder with the same key.
 */
export const getFolderView = (collection, dirPath) => {
  const base = origins.get(collection)?.base ?? collection;
  const views = getOrCreate(viewCache, base, () => createFolderViews(base));
  const path = `${stripSlashes(dirPath)}/`;

  return (
    views.find(({ key }) => isDescendantPath(/** @type {string} */ (key), path)) ?? {
      key: undefined,
      collection: base,
    }
  );
};

/**
 * Check whether an option of a collection returned by {@link getFolderView} comes from a folder.
 * @param {object} collection Collection.
 * @param {string} name Option name.
 * @returns {boolean} Result.
 */
export const isFolderOption = (collection, name) =>
  Object.hasOwn(origins.get(collection)?.overrides ?? {}, name);

/**
 * Get the path of the folder whose entry list shows an entry, matching `filterNestedEntries()`. In
 * the `subfolders` mode, `news/foo/_index` is listed in `news`, and `news/_index` in the root.
 * @param {InternalCollection} collection Entry’s collection.
 * @param {Entry} entry Entry.
 * @returns {string} Folder path relative to the collection folder. An empty string for the
 * collection folder, or if the collection doesn’t have nested entries.
 */
export const getListingDirPath = (collection, { subPath = '' }) => {
  const config = getNestedConfig(collection);

  return config
    ? subPath
        .split('/')
        .slice(0, config.subfolders ? -2 : -1)
        .join('/')
    : '';
};

/**
 * Get the collection as it applies to the folder an entry is listed in.
 * @template {InternalCollection} C
 * @param {C} collection Entry’s collection.
 * @param {Entry} entry Entry.
 * @returns {C} Collection. See {@link getFolderView}.
 */
export const getEntryFolderCollection = (collection, entry) =>
  getFolderView(collection, getListingDirPath(collection, entry)).collection;
