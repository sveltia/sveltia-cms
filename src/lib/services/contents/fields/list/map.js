import { isObject } from '@sveltia/utils/object';

import { getField } from '$lib/services/contents/entry/fields';
import { createContentConverter } from '$lib/services/contents/fields/list/converter';
import { isNumeric } from '$lib/services/utils/number';
import { isPlainObject } from '$lib/services/utils/object';

/**
 * @import { FlattenedEntryContent, GetFieldArgs } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * ListFieldWithSubFields,
 * ListFieldWithTypes,
 * RawEntryContent,
 * } from '$lib/types/public';
 */

/**
 * Regular expression matching a canonical array index, which a JavaScript object enumerates before
 * any other key, in ascending order, whatever order it was added in. Larger numbers are ordinary
 * keys, see {@link isArrayIndexKey}.
 */
const ARRAY_INDEX_REGEX = /^(?:0|[1-9]\d*)$/;
/**
 * Regular expression matching the key path of a subfield of a List field item, e.g.
 * `references.0.key`, capturing the list’s key path and the subfield name.
 */
const ITEM_SUBFIELD_KEY_PATH_REGEX = /^(.+)\.\d+\.([^.]+)$/;

/**
 * Get the name of the subfield whose value becomes the key of each item of the given field, if
 * it’s a List field with subfields or variable types stored as a map with the `map_key_field`
 * option.
 * @param {Field} fieldConfig Field configuration.
 * @returns {string | undefined} Subfield name.
 * @see https://github.com/sveltia/sveltia-cms/issues/1077
 */
export const getMapKeyField = (fieldConfig) => {
  if (fieldConfig.widget !== 'list' || !('fields' in fieldConfig || 'types' in fieldConfig)) {
    return undefined;
  }

  const { map_key_field: keyField } = /** @type {ListFieldWithSubFields | ListFieldWithTypes} */ (
    fieldConfig
  );

  return typeof keyField === 'string' && keyField ? keyField : undefined;
};

/**
 * Check if the given map key is a canonical array index, which a JavaScript object, and therefore
 * every parsed file, moves to the front of the map, so the items wouldn’t keep their order.
 * @param {string} key Map key.
 * @returns {boolean} Result.
 */
export const isArrayIndexKey = (key) => ARRAY_INDEX_REGEX.test(key) && Number(key) < 2 ** 32 - 1;

/**
 * Convert a map of keys to items, as stored in a file, to the list items the editor works with,
 * adding each key to its item as the given subfield. An array, e.g. a list saved before the option
 * was added, is returned as is, and so is anything else that isn’t a map of objects, which the List
 * field can’t edit either way.
 * @param {any} value Stored value.
 * @param {string} keyField Name of the subfield holding the key.
 * @returns {any} List items, or the value as is.
 */
export const mapToItems = (value, keyField) => {
  if (!isObject(value) || !Object.values(value).every((item) => item === null || isObject(item))) {
    return value;
  }

  // The map key wins over a property of the same name, which can’t be saved anyway
  return Object.entries(value).map(([key, item]) => ({ ...item, [keyField]: key }));
};

/**
 * Convert list items to a map of keys to items for the file, taking each key from the given
 * subfield, which is left out of the item. Anything other than an array is returned as is.
 * @param {any} value List items.
 * @param {string} keyField Name of the subfield holding the key.
 * @returns {any} Map, or the value as is.
 */
export const itemsToMap = (value, keyField) => {
  if (!Array.isArray(value)) {
    return value;
  }

  return Object.fromEntries(
    value.map((item) => {
      const { [keyField]: key = '', ...rest } = isObject(item) ? item : {};

      return [String(key), rest];
    }),
  );
};

/**
 * Check whether the given field is a List field stored as a map.
 * @param {Field} field Field configuration.
 * @returns {boolean} Result.
 */
const isMapList = (field) => !!getMapKeyField(field);

/**
 * Function converting the maps in a file to list items.
 */
const convertToItems = createContentConverter({
  matches: isMapList,
  // eslint-disable-next-line jsdoc/require-jsdoc
  before: (value, field) => mapToItems(value, /** @type {string} */ (getMapKeyField(field))),
});

/**
 * Function converting list items to the maps stored in a file.
 */
const convertToMaps = createContentConverter({
  matches: isMapList,
  // eslint-disable-next-line jsdoc/require-jsdoc
  after: (value, field) => itemsToMap(value, /** @type {string} */ (getMapKeyField(field))),
});

/**
 * Convert the List fields with the `map_key_field` option in the given content, at any depth: a
 * map of keys to items, as stored in a file, to the list items the editor works with, or the other
 * way around. The content isn’t modified; an object is copied only if something in it changes.
 * @param {RawEntryContent} content Unflattened entry content.
 * @param {Field[]} fields Fields the content is made of.
 * @param {boolean} toItems Whether to convert maps to list items, as when a file is loaded, rather
 * than list items to maps, as when it’s saved.
 * @returns {RawEntryContent} Converted content.
 * @see https://github.com/sveltia/sveltia-cms/issues/1077
 */
export const convertMapLists = (content, fields, toItems) =>
  (toItems ? convertToItems : convertToMaps)(content, fields);

/**
 * Check whether {@link mapToItems} loses a value of the given item: a property named as the key
 * subfield, which the map key replaces, unless it repeats the key, or a date, which is an object
 * without any property. The property counts even if it’s `null`, as it’s still in the file.
 * @param {string} key Map key.
 * @param {any} item Item stored under the key.
 * @param {string} keyField Name of the subfield holding the key.
 * @returns {boolean} Result.
 */
const losesItemValue = (key, item, keyField) => {
  if (item === null) {
    return false;
  }

  if (!isPlainObject(item)) {
    return true;
  }

  const { [keyField]: value } = item;

  return Object.hasOwn(item, keyField) && (typeof value === 'object' || String(value) !== key);
};

/**
 * Check whether {@link convertMapLists} loses a value of the given content while converting maps to
 * list items. The CMS never writes such a value.
 * @param {RawEntryContent} content Unflattened entry content, as stored in a file.
 * @param {Field[]} fields Fields the content is made of.
 * @returns {boolean} Result.
 */
export const losesMapItemValues = (content, fields) => {
  let lost = false;

  const search = createContentConverter({
    matches: isMapList,
    // eslint-disable-next-line jsdoc/require-jsdoc
    before: (value, field) => {
      const keyField = /** @type {string} */ (getMapKeyField(field));
      const items = mapToItems(value, keyField);

      lost ||=
        items !== value &&
        (!isPlainObject(value) ||
          Object.entries(value).some(([key, item]) => losesItemValue(key, item, keyField)));

      return items;
    },
  });

  search(content, fields);

  return lost;
};

/**
 * Get the List field the given key path is the key subfield of, if any, e.g. `references` for
 * `references.0.key` when the list has `map_key_field: key`.
 * @param {GetFieldArgs} getFieldArgs Arguments for {@link getField}, with the key path of the
 * subfield.
 * @returns {{ listKeyPath: FieldKeyPath, keyField: string } | undefined} The list’s key path and
 * the subfield name, or `undefined` if the key path isn’t a key subfield.
 */
export const getMapKeyInfo = (getFieldArgs) => {
  // A List field in a rich text editor component is saved with the component, not as a map
  if (getFieldArgs.componentName) {
    return undefined;
  }

  const [, listKeyPath, name] = getFieldArgs.keyPath.match(ITEM_SUBFIELD_KEY_PATH_REGEX) ?? [];

  if (!listKeyPath) {
    return undefined;
  }

  const listField = getField({ ...getFieldArgs, keyPath: listKeyPath });

  if (!listField || getMapKeyField(listField) !== name) {
    return undefined;
  }

  return { listKeyPath, keyField: name };
};

/**
 * Get the key paths of the key subfield of every item of a keyed List field, e.g.
 * `references.0.key`, `references.1.key` and so on.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.valueMap Entry values.
 * @param {FieldKeyPath} args.listKeyPath Key path of the list.
 * @param {string} args.keyField Name of the key subfield.
 * @returns {FieldKeyPath[]} Key paths.
 */
export const getMapKeyPaths = ({ valueMap, listKeyPath, keyField }) => {
  const prefix = `${listKeyPath}.`;
  const suffix = `.${keyField}`;

  // This runs as the user types a key, so the cheap string tests are done first
  return Object.keys(valueMap).filter(
    (keyPath) =>
      keyPath.startsWith(prefix) &&
      keyPath.endsWith(suffix) &&
      isNumeric(keyPath.slice(prefix.length, -suffix.length)),
  );
};

/**
 * Check whether another item of the same keyed List field has the same key.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.valueMap Entry values.
 * @param {FieldKeyPath} args.keyPath Key path of the key subfield being checked.
 * @param {FieldKeyPath} args.listKeyPath Key path of the list.
 * @param {string} args.keyField Name of the key subfield.
 * @param {any} args.value Key.
 * @returns {boolean} Result.
 */
export const isMapKeyTaken = ({ valueMap, keyPath, listKeyPath, keyField, value }) =>
  getMapKeyPaths({ valueMap, listKeyPath, keyField }).some(
    (otherKeyPath) =>
      otherKeyPath !== keyPath &&
      valueMap[otherKeyPath] !== undefined &&
      valueMap[otherKeyPath] !== null &&
      String(valueMap[otherKeyPath]) === String(value),
  );
