import { isObject } from '@sveltia/utils/object';

import {
  fitFieldOptions,
  getChildKind,
  getFieldType,
  isPropertyItem,
  PROPERTY_LIST_FIELD_TYPES,
} from '$lib/services/config/editor/field-types';
import { checkNewName, getTakenNames } from '$lib/services/config/editor/names';
import { isFieldsetInclude } from '$lib/services/config/fieldsets';
import { isValidName } from '$lib/services/config/parser/utils/validator';
import { DEFAULT_SEO_PROPERTIES } from '$lib/services/config/seo-fields';
import { FIELD_HOLDER_TYPES } from '$lib/services/contents/fields';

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
const FIELD_TREE_OPTIONS = ['widget', 'fields', 'types', 'field'];

/**
 * Get the options of a node to leave out of its settings form, as the field tree handles them. The
 * `fields` option of an Image or SEO field lists its properties, so it goes in the form. The field
 * tree also has the ordinary fields listed along with the properties of an SEO field.
 * @param {FieldNode} node Node.
 * @returns {string[]} Option names.
 */
export const getFieldTreeOptions = ({ item, isType }) =>
  !isType && PROPERTY_LIST_FIELD_TYPES.includes(getFieldType(item))
    ? FIELD_TREE_OPTIONS.filter((key) => key !== 'fields')
    : FIELD_TREE_OPTIONS;

/**
 * Get the children of a node in the field tree.
 * @param {FieldNode} node Node.
 * @returns {FieldNode[]} Children: the subfields, or the variable types. The properties of an SEO
 * field are left out, as they go in its settings form.
 */
export const getFieldChildren = (node) => {
  const { item } = node;
  const kind = getChildKind(node);

  if (kind === 'field') {
    return [{ item: item.field, isType: false }];
  }

  return /** @type {any[]} */ (kind ? item[kind] : [])
    .filter((child) => isObject(child) && !isPropertyItem(item, child))
    .map((child) => ({ item: child, isType: kind === 'types' }));
};

/**
 * Get the list holding the children of a node in the field tree, whose order can be changed.
 * @param {FieldNode} node Node.
 * @returns {Record<string, any>[] | undefined} List of the subfields or variable types, or
 * `undefined` if the node has none, or only the single subfield of a List field, which has no list.
 */
export const getFieldChildList = (node) => {
  const kind = getChildKind(node);

  return kind === 'types' || kind === 'fields' ? node.item[kind] : undefined;
};

/**
 * Get where a new child of a node in the field tree goes.
 * @param {FieldNode | undefined} node Node, or `undefined` for the top level, whose fields are held
 * by a collection or file.
 * @returns {'fields' | 'types' | undefined} Key of the list the child goes in, or `undefined` if
 * the node can’t have more children: a field of another type, a List field with a single subfield,
 * or a fieldset include, whose fields are defined elsewhere.
 */
export const getChildListKey = (node) => {
  if (!node) {
    return 'fields';
  }

  if (isFieldsetInclude(node.item)) {
    return undefined;
  }

  const kind = getChildKind(node);

  if (kind === 'field' || (!node.isType && !FIELD_HOLDER_TYPES.includes(getFieldType(node.item)))) {
    return undefined;
  }

  return kind === 'types' ? 'types' : 'fields';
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
 * Get the items a list has, including the default properties of an SEO field without any.
 * @param {Record<string, any>} holder Collection, file or field holding the list.
 * @param {'fields' | 'types'} key Key of the list.
 * @returns {any} Items, or the value as is if it’s not a list.
 */
export const getFieldListItems = (holder, key) =>
  holder.widget === 'seo' && !holder[key]?.length ? DEFAULT_SEO_PROPERTIES : holder[key];

/**
 * Add a field or variable type to a node, or to the top level.
 * @param {Record<string, any>} holder Collection, file or field holding the list.
 * @param {'fields' | 'types'} key Key of the list.
 * @param {Record<string, any>} item Field or variable type.
 * @returns {Record<string, any>} Item as added to the list, which is a different object if the
 * holder is a state: its proxy.
 */
export const addField = (holder, key, item) => {
  if (!Array.isArray(holder[key]) || !holder[key].length) {
    const items = getFieldListItems(holder, key);

    // A copy, as the default properties are shared
    holder[key] = Array.isArray(items) ? [...items] : [];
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
 * an error. An SEO field left without anything goes back to its default properties.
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

    if (!location.list.length && ['list', 'seo'].includes(getFieldType(parent))) {
      delete parent[key];
    }
  }

  // A plain list doesn’t take the options of a list with subfields, such as `summary`
  if (getFieldType(parent) === 'list' && !getChildKind({ item: parent, isType: false })) {
    fitFieldOptions(parent);
  }

  return true;
};
