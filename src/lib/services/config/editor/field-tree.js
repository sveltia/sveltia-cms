import { isObject } from '@sveltia/utils/object';

import {
  fitFieldOptions,
  getFieldType,
  PARENT_FIELD_TYPES,
} from '$lib/services/config/editor/field-types';
import { checkNewName, getTakenNames } from '$lib/services/config/editor/names';
import { isValidName } from '$lib/services/config/parser/utils/validator';

/**
 * @import { FieldNode } from '$lib/services/config/editor/field-types';
 */

/**
 * Key of a field or variable type holding its subfields: `fields`, or `types` for the variable
 * types of a List or Object field, or `field` for the single subfield of a List field.
 * @typedef {'fields' | 'types' | 'field'} FieldChildKey
 */

/**
 * Where a field or variable type is in the tree: in a list, or as the single subfield of a List
 * field, which has no list. The parent is the collection, collection file, singleton, field or
 * variable type holding it.
 * @typedef {{
 * parent: Record<string, any>, key: 'fields' | 'types', list: Record<string, any>[], index: number
 * } | { parent: Record<string, any>, key: 'field' }} FieldLocation
 */

/**
 * Options of a field handled by the field tree rather than its settings form.
 */
export const FIELD_TREE_OPTIONS = ['widget', 'fields', 'types', 'field'];

/**
 * Get the children of a node in the field tree.
 * @param {FieldNode} node Node.
 * @returns {FieldNode[]} Children: the subfields, or the variable types.
 */
export const getFieldChildren = ({ item, isType }) => {
  if (!isType && !PARENT_FIELD_TYPES.includes(getFieldType(item))) {
    return [];
  }

  if (!isType && Array.isArray(item.types)) {
    return item.types.filter(isObject).map((type) => ({ item: type, isType: true }));
  }

  if (!isType && isObject(item.field)) {
    return [{ item: item.field, isType: false }];
  }

  return (Array.isArray(item.fields) ? item.fields : [])
    .filter(isObject)
    .map((field) => ({ item: field, isType: false }));
};

/**
 * Get the list holding the children of a node in the field tree, whose order can be changed.
 * @param {FieldNode} node Node.
 * @returns {Record<string, any>[] | undefined} List of the subfields or variable types, or
 * `undefined` if the node has none, or only the single subfield of a List field, which has no list.
 */
export const getFieldChildList = ({ item, isType }) => {
  if (!isType && !PARENT_FIELD_TYPES.includes(getFieldType(item))) {
    return undefined;
  }

  if (!isType && Array.isArray(item.types)) {
    return item.types;
  }

  return Array.isArray(item.fields) ? item.fields : undefined;
};

/**
 * Get where a new child of a node in the field tree goes.
 * @param {FieldNode | undefined} node Node, or `undefined` for the top level, whose fields are held
 * by a collection or file.
 * @returns {'fields' | 'types' | undefined} Key of the list the child goes in, or `undefined` if
 * the node can’t have more children: a field of another type, or a List field with a single
 * subfield.
 */
export const getChildListKey = (node) => {
  if (!node || node.isType) {
    return 'fields';
  }

  const { item } = node;

  if (!PARENT_FIELD_TYPES.includes(getFieldType(item)) || item.field) {
    return undefined;
  }

  return item.types ? 'types' : 'fields';
};

/**
 * Find where a field or variable type is in the tree.
 * @param {Record<string, any>} parent Collection, collection file or singleton holding the
 * top-level fields, or a field or variable type to search below.
 * @param {Record<string, any>} target Field or variable type to find.
 * @returns {FieldLocation | undefined} Location, or `undefined` if it’s not in the tree.
 */
export const findFieldLocation = (parent, target) => {
  /** @type {FieldLocation | undefined} */
  let location;

  /** @type {('fields' | 'types')[]} */ (['fields', 'types']).some((key) => {
    const list = parent[key];

    return (
      Array.isArray(list) &&
      list.some((item, index) => {
        if (item === target) {
          location = { parent, key, list, index };
        } else if (isObject(item)) {
          location = findFieldLocation(item, target);
        }

        return !!location;
      })
    );
  });

  if (!location && isObject(parent.field)) {
    location =
      parent.field === target ? { parent, key: 'field' } : findFieldLocation(parent.field, target);
  }

  return location;
};

/**
 * Check the name of a new field or variable type.
 * @param {string} name Name.
 * @param {Record<string, any>[] | undefined} siblings Items of the list it will be added to.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, or `undefined` if the name can be
 * used.
 */
export const checkNewFieldName = (name, siblings) =>
  checkNewName(name, { takenNames: getTakenNames([siblings ?? []]), isValid: isValidName });

/**
 * Add a field or variable type to a node, or to the top level, or a file to a file collection.
 * @param {Record<string, any>} holder Collection, file or field holding the list.
 * @param {'fields' | 'types' | 'files'} key Key of the list.
 * @param {Record<string, any>} item Field or variable type.
 * @returns {Record<string, any>} Item as added to the list, which is a different object if the
 * holder is a state: its proxy.
 */
export const addField = (holder, key, item) => {
  if (!Array.isArray(holder[key])) {
    holder[key] = [];
  }

  holder[key].push(item);

  // A plain list takes options that a list with subfields doesn’t, such as `pattern`
  if (holder.widget === 'list') {
    fitFieldOptions(holder);
  }

  return holder[key].at(-1);
};

/**
 * Remove a field or variable type from the tree. Removing the single subfield, or the last of the
 * subfields or variable types, of a List field makes it a simple list, as an empty list of them is
 * an error.
 * @param {Record<string, any>} holder Collection, collection file or singleton holding the fields.
 * @param {Record<string, any>} target Field or variable type.
 * @returns {boolean} Whether it was found and removed.
 */
export const removeField = (holder, target) => {
  const location = findFieldLocation(holder, target);

  if (!location) {
    return false;
  }

  const { parent, key } = location;

  if (key === 'field') {
    delete parent.field;
  } else {
    location.list.splice(location.index, 1);

    if (!location.list.length && getFieldType(parent) === 'list') {
      delete parent[key];
    }
  }

  // A plain list doesn’t take the options of a list with subfields, such as `summary`
  if (getFieldType(parent) === 'list' && !parent.field && !parent.fields && !parent.types) {
    fitFieldOptions(parent);
  }

  return true;
};
