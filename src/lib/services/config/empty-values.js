import { isObject } from '@sveltia/utils/object';

/**
 * Options holding a list of objects the parser goes through: collections, collection files and
 * singletons, field groups, fields, variable types, and folders of nested entries.
 */
const OBJECT_LIST_OPTIONS = [
  'collections',
  'singletons',
  'files',
  'companion_files',
  'field_groups',
  'fields',
  'types',
  'folders',
];

/**
 * Options telling the types of collections apart, besides `divider`, whose item is a divider
 * whatever its value.
 */
const COLLECTION_TYPE_OPTIONS = ['files', 'folder', 'file'];

/**
 * Remove the empty items from the lists held in the given options of an object, in place. Only
 * `null` and `undefined` are removed.
 * @param {Record<string, any>} target Object holding the options.
 * @param {string[]} options Option names. One that doesn’t hold a list is left as it is.
 */
const removeEmptyItems = (target, options) => {
  options.forEach((option) => {
    if (Array.isArray(target[option])) {
      target[option] = target[option].filter((item) => item !== null && item !== undefined);
    }
  });
};

/**
 * Remove the empty items from the lists of objects in a configuration, in place, and in the objects
 * those hold, at any depth. A list of another kind under the same name, like the field names of
 * `bulk_edit.fields`, only loses its empty items, if any.
 * @param {unknown} value Configuration, or a value in it.
 */
const removeEmptyListItems = (value) => {
  if (Array.isArray(value)) {
    value.forEach(removeEmptyListItems);

    return;
  }

  if (!isObject(value)) {
    return;
  }

  removeEmptyItems(value, OBJECT_LIST_OPTIONS);
  Object.values(value).forEach(removeEmptyListItems);
};

/**
 * Remove the collection lists that aren’t lists, and the items of them that aren’t objects, like
 * `- posts` in YAML, in place. The collections, singletons and collection files are read all over
 * the parser, e.g. to tell a divider by `'divider' in collection`, which throws on a string.
 * @param {Record<string, any>} config Configuration, without empty list items.
 */
const removeInvalidCollectionItems = (config) => {
  ['collections', 'singletons'].forEach((option) => {
    if (option in config && !Array.isArray(config[option])) {
      delete config[option];
    }
  });

  if (Array.isArray(config.singletons)) {
    config.singletons = config.singletons.filter(isObject);
  }

  if (Array.isArray(config.collections)) {
    config.collections = config.collections.filter(isObject);

    config.collections.forEach((/** @type {Record<string, any>} */ collection) => {
      ['files', 'companion_files'].forEach((option) => {
        if (Array.isArray(collection[option])) {
          collection[option] = collection[option].filter(isObject);
        }
      });
    });
  }
};

/**
 * Remove the options telling the types of collections apart from the collections that have them
 * empty, in place, so a `folder` collection with an empty `files` is an entry collection. The
 * parser and the rest of the app tell the types apart by the options a collection has, e.g.
 * `'files' in collection`.
 * @param {Record<string, any>} config Configuration, without empty list items.
 */
const removeEmptyCollectionOptions = (config) => {
  if (!Array.isArray(config.collections)) {
    return;
  }

  config.collections.forEach((collection) => {
    COLLECTION_TYPE_OPTIONS.forEach((option) => {
      if (collection[option] === null) {
        delete collection[option];
      }
    });
  });
};

/**
 * Remove the empty values from a configuration, in place, once the JSON schema has reported them:
 * the empty items of its lists of objects, e.g. a stray `-` in YAML, and the empty options telling
 * the types of collections apart, like `files:` with nothing under it, which the schema takes as
 * missing. The collection lists of another type, and their items that aren’t objects, go as well.
 * Everything else reads the configuration that is left, so it doesn’t have to skip them.
 * @param {Record<string, any>} config Configuration.
 */
export const removeEmptyValues = (config) => {
  // The fieldsets are lists of fields as well, but keyed by a name of the user’s choice
  if (isObject(config.fieldsets)) {
    removeEmptyItems(config.fieldsets, Object.keys(config.fieldsets));
  }

  removeEmptyListItems(config);
  removeInvalidCollectionItems(config);
  removeEmptyCollectionOptions(config);
};
