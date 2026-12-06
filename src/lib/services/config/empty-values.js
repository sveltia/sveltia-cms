import { isObject } from '@sveltia/utils/object';

/**
 * Options holding a list of objects the parser goes through: collections, collection files and
 * singletons, fields, and variable types.
 */
const OBJECT_LIST_OPTIONS = ['collections', 'singletons', 'files', 'fields', 'types'];
/**
 * Options telling the types of collections apart, besides `divider`, whose item is a divider
 * whatever its value.
 */
const COLLECTION_TYPE_OPTIONS = ['files', 'folder', 'file'];

/**
 * Remove the empty items from the lists of objects in a configuration, in place, and in the objects
 * those hold, at any depth. Only `null` and `undefined` are removed, so a list of another kind
 * under the same name, like the field names of `bulk_edit.fields`, is left as it is.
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

  Object.entries(value).forEach(([key, child]) => {
    if (OBJECT_LIST_OPTIONS.includes(key) && Array.isArray(child)) {
      value[key] = child.filter((item) => item !== null && item !== undefined);
    }

    removeEmptyListItems(value[key]);
  });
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

    config.collections.forEach((collection) => {
      if (Array.isArray(collection.files)) {
        collection.files = collection.files.filter(isObject);
      }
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
  removeEmptyListItems(config);
  removeInvalidCollectionItems(config);
  removeEmptyCollectionOptions(config);
};
