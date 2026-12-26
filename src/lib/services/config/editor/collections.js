import { _ } from '@sveltia/i18n';

import { getCollectionHolders } from '$lib/services/config/collection-holders';
import { dropEmptyCollectionList } from '$lib/services/config/editor/collection-groups';
import { moveListItemBy } from '$lib/services/config/editor/list';
import { checkNewName, getTakenNames } from '$lib/services/config/editor/names';
import { isFieldsetInclude } from '$lib/services/config/fieldset-include';

/**
 * Kind of an item in the `collections` or `singletons` list of the configuration.
 * @typedef {'entry' | 'file' | 'divider' | 'singleton'} CollectionItemKind
 */

/**
 * List of the configuration holding collections: `collections`, which holds entry and file
 * collections, or `singletons`. Both can hold dividers.
 * @typedef {'collections' | 'singletons'} CollectionListKey
 */

/**
 * Get the name to show for a collection, file, field or variable type: its label, or its name.
 * @param {Record<string, any> | undefined} item Item.
 * @returns {string | undefined} Label or name, or `undefined` if it has neither as a non-empty
 * string, so the caller can show a placeholder.
 */
export const getItemDisplayName = (item) =>
  [item?.label, item?.name].find((value) => typeof value === 'string' && value !== '');

/**
 * Get the label to show for a collection, file, field or variable type: its label, or its name, or
 * the name of the fieldset for a fieldset include, or a placeholder if it has none of them.
 * @param {Record<string, any> | undefined} item Item.
 * @returns {string} Label.
 */
export const getItemLabel = (item) =>
  getItemDisplayName(item) ??
  ((isFieldsetInclude(item) && item.include) || _('config_editor.unnamed'));

/**
 * Get the kind of an item in a collection list.
 * @param {Record<string, any>} item Item.
 * @param {CollectionListKey} listKey List the item is in.
 * @returns {CollectionItemKind} Kind.
 */
export const getCollectionItemKind = (item, listKey) => {
  if (item.divider === true) {
    return 'divider';
  }

  if (listKey === 'singletons') {
    return 'singleton';
  }

  return Array.isArray(item.files) ? 'file' : 'entry';
};

/**
 * Get the name of the JSON schema definition describing an item of a collection list, which the
 * editor builds its form from.
 * @param {CollectionItemKind} kind Kind of the item.
 * @returns {string | undefined} Definition name, or `undefined` for a divider, which has nothing to
 * edit.
 */
export const getCollectionItemDefinition = (kind) =>
  /** @type {Record<CollectionItemKind, string | undefined>} */ ({
    entry: 'EntryCollection',
    file: 'FileCollection',
    singleton: 'CollectionFile',
    divider: undefined,
  })[kind];

/**
 * Get the names taken by the collections and singletons of a configuration, including those in
 * collection groups, which a new one can’t use.
 * @param {Record<string, any>} config Configuration.
 * @returns {Set<string>} Names.
 */
export const getTakenCollectionNames = (config) =>
  getTakenNames(
    getCollectionHolders(config).flatMap(({ collections, singletons }) => [
      collections ?? [],
      singletons ?? [],
    ]),
  );

/**
 * Check if a name can be used in the CMS URLs as it is: letters, digits, hyphens and underscores.
 * @param {string} name Name.
 * @returns {boolean} Result.
 */
const isValidCollectionName = (name) => /^[\w-]+$/.test(name);

/**
 * Check the name of a new collection or singleton.
 * @param {string} name Name.
 * @param {Record<string, any>} config Configuration.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, or `undefined` if the name can be
 * used.
 */
export const checkNewCollectionName = (name, config) =>
  checkNewName(name, {
    takenNames: getTakenCollectionNames(config),
    isValid: isValidCollectionName,
  });

/**
 * Check the name of a new file of a file collection, which is used in the CMS URLs too.
 * @param {string} name Name.
 * @param {Record<string, any>} collection File collection.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, or `undefined` if the name can be
 * used.
 */
export const checkNewCollectionFileName = (name, collection) =>
  checkNewName(name, {
    takenNames: getTakenNames([Array.isArray(collection.files) ? collection.files : []]),
    isValid: isValidCollectionName,
  });

/**
 * Fields a new entry collection or singleton starts with, as at least one is needed. The user can
 * rename or replace it.
 * @returns {Record<string, any>[]} Fields.
 */
const getDefaultFields = () => [{ name: 'title', label: 'Title', widget: 'string' }];

/**
 * Create a collection list item.
 * @param {object} args Arguments.
 * @param {Exclude<CollectionItemKind, 'divider'>} args.kind Kind of the item.
 * @param {string} args.name Name.
 * @param {string} [args.label] Label.
 * @param {string} args.path Folder of an entry collection, or the file of the first file of a file
 * collection, or of a singleton.
 * @returns {Record<string, any>} Item.
 */
export const createCollectionItem = ({ kind, name, label, path }) => {
  const labelProp = label ? { label } : {};

  if (kind === 'entry') {
    return { name, ...labelProp, folder: path, create: true, fields: getDefaultFields() };
  }

  const file = { name, ...labelProp, file: path, fields: getDefaultFields() };

  if (kind === 'singleton') {
    return file;
  }

  return { name, ...labelProp, files: [file] };
};

/**
 * Create a file of a file collection.
 * @param {object} args Arguments.
 * @param {string} args.name Name.
 * @param {string} [args.label] Label.
 * @param {string} args.path Path of the file.
 * @returns {Record<string, any>} File.
 */
export const createCollectionFile = ({ name, label, path }) =>
  createCollectionItem({ kind: 'singleton', name, label, path });

/**
 * Create a divider, which separates the collections in the sidebar.
 * @returns {Record<string, any>} Divider.
 */
export const createDivider = () => ({ divider: true });

/**
 * Add an item to the end of a collection list, creating the list if needed.
 * @param {Record<string, any>} holder Configuration or collection group holding the list.
 * @param {CollectionListKey} listKey List.
 * @param {Record<string, any>} item Item.
 * @returns {number} Index of the new item.
 */
export const addCollectionItem = (holder, listKey, item) => {
  holder[listKey] ??= [];
  holder[listKey].push(item);

  return holder[listKey].length - 1;
};

/**
 * Move an item of a collection list up or down by one.
 * @param {Record<string, any>} holder Configuration or collection group holding the list.
 * @param {CollectionListKey} listKey List.
 * @param {number} index Index of the item.
 * @param {-1 | 1} offset Where to move the item: `-1` up, `1` down.
 * @returns {number} New index of the item, which is the same if it can’t be moved further.
 */
export const moveCollectionItem = (holder, listKey, index, offset) =>
  moveListItemBy(holder[listKey], index, offset);

/**
 * Remove an item from a collection list. The content files of a removed collection are left in the
 * repository. An emptied list is removed, except the root `collections` list of a configuration
 * without collection groups, as the CMS requires it.
 * @param {Record<string, any>} holder Configuration or collection group holding the list.
 * @param {CollectionListKey} listKey List.
 * @param {number} index Index of the item.
 * @param {Record<string, any>} config Configuration.
 */
export const removeCollectionItem = (holder, listKey, index, config) => {
  /** @type {any[] | undefined} */
  const list = holder[listKey];

  list?.splice(index, 1);
  dropEmptyCollectionList(config, holder, listKey);
};

/**
 * Add a file to a file collection, creating the list if needed.
 * @param {Record<string, any>} collection File collection.
 * @param {Record<string, any>} file File.
 * @returns {Record<string, any>} File as added to the list, which is a different object if the
 * collection is a state: its proxy.
 */
export const addCollectionFile = (collection, file) => {
  if (!Array.isArray(collection.files)) {
    collection.files = [];
  }

  collection.files.push(file);

  return collection.files.at(-1);
};

/**
 * Remove a file from a file collection. Its content file is left in the repository.
 * @param {Record<string, any>} collection File collection.
 * @param {number} index Index of the file.
 */
export const removeCollectionFile = (collection, index) => {
  if (Array.isArray(collection.files)) {
    collection.files.splice(index, 1);
  }
};
