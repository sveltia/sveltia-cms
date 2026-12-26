import { isObject } from '@sveltia/utils/object';

import {
  fitFieldOptions,
  getChildKind,
  getFieldType,
  isPropertyItem,
  PROPERTY_LIST_FIELD_TYPES,
} from '$lib/services/config/editor/field-types';
import { checkNewName, getTakenNames } from '$lib/services/config/editor/names';
import { isFieldsetInclude } from '$lib/services/config/fieldset-include';
import { isValidName } from '$lib/services/config/parser/utils/validator';
import { DEFAULT_SEO_PROPERTIES } from '$lib/services/config/seo-fields';
import { FIELD_HOLDER_TYPES, PARENT_FIELD_TYPES } from '$lib/services/contents/fields';

/**
 * @import { FieldNode } from '$lib/services/config/editor/field-types';
 */

/**
 * Key of a field or variable type holding its subfields: `fields`, or `field_groups` for field
 * groups, or `types` for the variable types of a List or Object field, or `field` for the single
 * subfield of a List field.
 * @typedef {'fields' | 'field_groups' | 'types' | 'field'} FieldChildKey
 */

/**
 * Where a field, variable type or field group is in the tree: in a list, or as the single subfield
 * of a List field, which has no list. The parent is the collection, collection file, singleton,
 * field group, field or variable type holding it.
 * @typedef {{
 * parent: Record<string, any>, key: 'field_groups' | 'fields' | 'types',
 * list: Record<string, any>[], index: number
 * } | { parent: Record<string, any>, key: 'field' }} FieldLocation
 */

/**
 * Options of a field handled by the field tree rather than its settings form.
 */
const FIELD_TREE_OPTIONS = ['widget', 'fields', 'field_groups', 'types', 'field'];

/**
 * Get the options of a node to leave out of its settings form, as the field tree handles them. The
 * `fields` option of a DateTime, Image or SEO field lists its properties, so it goes in the form.
 * The field tree also has the ordinary fields listed along with the properties of an SEO field.
 * @param {FieldNode} node Node.
 * @returns {string[]} Option names.
 */
export const getFieldTreeOptions = ({ item, isType, isGroup = false }) => {
  if (isGroup) {
    return ['fields'];
  }

  return !isType && PROPERTY_LIST_FIELD_TYPES.includes(getFieldType(item))
    ? FIELD_TREE_OPTIONS.filter((key) => key !== 'fields')
    : FIELD_TREE_OPTIONS;
};

/**
 * Check whether the fields of a collection, collection file, singleton, List or Object field, or
 * variable type are in field groups.
 * @param {Record<string, any>} holder Holder of the fields.
 * @returns {boolean} Result.
 */
export const hasFieldGroups = (holder) => Array.isArray(holder.field_groups);

/**
 * Get the field groups of a holder of fields, leaving out the items of the list that aren’t
 * objects, such as an empty item in YAML, which the JSON schema reports.
 * @param {Record<string, any>} holder Holder of the fields.
 * @returns {Record<string, any>[]} Groups, or an empty list if the fields aren’t grouped.
 */
export const getFieldGroupItems = (holder) =>
  hasFieldGroups(holder) ? holder.field_groups.filter(isObject) : [];

/**
 * Get the children of a node in the field tree.
 * @param {FieldNode} node Node.
 * @returns {FieldNode[]} Children: the subfields, field groups, or variable types. The properties
 * of an SEO field are left out, as they go in its settings form.
 */
export const getFieldChildren = (node) => {
  const { item } = node;
  const kind = getChildKind(node);

  if (kind === 'field') {
    return [{ item: item.field, isType: false }];
  }

  return /** @type {any[]} */ (kind ? item[kind] : [])
    .filter((child) => isObject(child) && !isPropertyItem(item, child))
    .map((child) => ({
      item: child,
      isType: kind === 'types',
      ...(kind === 'field_groups' ? { isGroup: true } : {}),
    }));
};

/**
 * Get the top-level nodes of the field tree of a collection, collection file, singleton or
 * fieldset: its field groups, if it has them, or its fields.
 * @param {Record<string, any>} holder Holder of the fields, a deep state.
 * @returns {FieldNode[]} Nodes.
 */
export const getTopFieldNodes = (holder) => getFieldChildren({ item: holder, isType: true });

/**
 * Get the list holding the top-level nodes of the field tree, whose order can be changed.
 * @param {Record<string, any>} holder Holder of the fields.
 * @returns {Record<string, any>[] | undefined} List of the field groups or the fields.
 */
export const getTopFieldList = (holder) =>
  hasFieldGroups(holder) ? holder.field_groups : holder.fields;

/**
 * Get the list holding the children of a node in the field tree, whose order can be changed.
 * @param {FieldNode} node Node.
 * @returns {Record<string, any>[] | undefined} List of the subfields, field groups or variable
 * types, or `undefined` if the node has none, or only the single subfield of a List field, which
 * has no list.
 */
export const getFieldChildList = (node) => {
  const kind = getChildKind(node);

  return kind && kind !== 'field' ? node.item[kind] : undefined;
};

/**
 * Get where a new child of a node in the field tree goes. A node with field groups takes it in one
 * of them, see {@link getFieldAddParent}.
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
 * Keys of the lists a field, variable type or field group can be in.
 * @type {('field_groups' | 'fields' | 'types')[]}
 */
const LOCATION_LIST_KEYS = ['field_groups', 'fields', 'types'];

/**
 * Find where a field, variable type or field group is in the tree.
 * @param {Record<string, any>} parent Collection, collection file or singleton holding the
 * top-level fields, or a field or variable type to search below.
 * @param {Record<string, any>} target Field or variable type to find.
 * @returns {FieldLocation | undefined} Location, or `undefined` if it’s not in the tree.
 */
export const findFieldLocation = (parent, target) => {
  /** @type {FieldLocation | undefined} */
  let location;

  LOCATION_LIST_KEYS.some((key) => {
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
 * Replace an option of an object with another, in place, keeping its position among the options,
 * so the configuration file is written with the new option where the old one was.
 * @param {Record<string, any>} target Object, a deep state.
 * @param {string} oldKey Option to replace.
 * @param {string} newKey New option.
 * @param {any} value Value of the new option.
 */
const replaceOption = (target, oldKey, newKey, value) => {
  const entries = Object.entries(target).map(([key, current]) =>
    key === oldKey ? [newKey, value] : [key, current],
  );

  Object.keys(target).forEach((key) => {
    delete target[key];
  });
  entries.forEach(([key, current]) => {
    target[key] = current;
  });
};

/**
 * Get the object a new field or variable type is added to when a holder is chosen: its last field
 * group, if it has any, or itself.
 * @param {Record<string, any>} holder Collection, file, field, variable type or field group.
 * @param {'fields' | 'types'} key Key of the list.
 * @returns {Record<string, any>} Object to add to.
 */
export const getFieldAddParent = (holder, key) =>
  // An SEO field can’t be grouped, so any group of one is ignored
  (key === 'fields' && holder.widget !== 'seo' ? getFieldGroupItems(holder).at(-1) : undefined) ??
  holder;

/**
 * Get the items whose names are taken when a new item is added to a list: those of the list, or
 * those of every field group of the holder, as field names are unique across the groups.
 * @param {Record<string, any>} root Collection, collection file or singleton holding the fields.
 * @param {Record<string, any>} parent Object the item is added to.
 * @param {'fields' | 'types'} key Key of the list.
 * @returns {any} Items, or the value of the option as is if it’s not a list.
 */
export const getSiblingItems = (root, parent, key) => {
  const location = findFieldLocation(root, parent);

  if (location?.key === 'field_groups') {
    // eslint-disable-next-line no-use-before-define
    return getTopFields(location.parent);
  }

  return getFieldListItems(parent, key);
};

/**
 * Add a field or variable type to a node, or to the top level.
 * @param {Record<string, any>} holder Collection, file or field holding the list.
 * @param {'fields' | 'types'} key Key of the list.
 * @param {Record<string, any>} item Field or variable type.
 * @returns {Record<string, any>} Item as added to the list, which is a different object if the
 * holder is a state: its proxy.
 */
export const addField = (holder, key, item) => {
  // Fields can’t be listed along with field groups, so a list without any group is replaced
  if (key === 'fields' && hasFieldGroups(holder) && !getFieldGroupItems(holder).length) {
    if ('fields' in holder) {
      delete holder.field_groups;
    } else {
      replaceOption(holder, 'field_groups', 'fields', []);
    }
  }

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
 * subfields, field groups or variable types, of a List field makes it a simple list, as an empty
 * list of them is an error. An SEO field left without anything goes back to its default properties.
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
  } else if (key === 'field_groups') {
    location.list.splice(location.index, 1);

    if (location.list.length) {
      return true;
    }

    // Without a group, the fields are listed as they used to be, though an empty list of them is an
    // error for a List field
    if ('fields' in parent || getFieldType(parent) === 'list') {
      delete parent.field_groups;
    } else {
      replaceOption(parent, 'field_groups', 'fields', []);
    }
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

/**
 * Remove the `fields` and `field_groups` options of a holder that can do without them, such as an
 * index file, once they’re empty, as an empty list would mean it has no fields rather than the
 * collection’s.
 * @param {Record<string, any>} holder Holder of the fields, a deep state.
 */
export const removeEmptyFieldLists = (holder) => {
  ['fields', 'field_groups'].forEach((key) => {
    if (Array.isArray(holder[key]) && !holder[key].length) {
      delete holder[key];
    }
  });
};

/**
 * Get every field of a holder, across its field groups if it has them. The names of the fields must
 * be unique across the groups.
 * @param {Record<string, any>} holder Holder of the fields.
 * @returns {any[]} Fields, and anything else the lists hold.
 */
export const getTopFields = (holder) =>
  hasFieldGroups(holder)
    ? getFieldGroupItems(holder).flatMap((group) =>
        Array.isArray(group.fields) ? group.fields : [],
      )
    : (getFieldListItems(holder, 'fields') ?? []);

/**
 * Find the field group a field is in, at any depth, along with the holder of the group.
 * @param {Record<string, any>} root Collection, collection file or singleton holding the fields.
 * @param {Record<string, any>} field Field.
 * @returns {{ holder: Record<string, any>, group: Record<string, any> } | undefined} Group and its
 * holder, or `undefined` if the field isn’t in a group.
 */
export const findOwnFieldGroup = (root, field) => {
  const location = findFieldLocation(root, field);

  if (location?.key !== 'fields') {
    return undefined;
  }

  const group = location.parent;
  const groupLocation = findFieldLocation(root, group);

  return groupLocation?.key === 'field_groups'
    ? { holder: groupLocation.parent, group }
    : undefined;
};

/**
 * Check whether the fields of a field or variable type in the tree can be put in field groups. A
 * List field has to have subfields, and neither an SEO field, a single subfield nor variable types
 * can be grouped.
 * @param {FieldNode} node Node.
 * @returns {boolean} Result.
 */
export const canHaveFieldGroups = (node) => {
  const { item, isType, isGroup = false } = node;

  if (isGroup || isFieldsetInclude(item)) {
    return false;
  }

  const kind = getChildKind(node);

  if (kind === 'fields' || kind === 'field_groups') {
    return isType || PARENT_FIELD_TYPES.includes(getFieldType(item));
  }

  return !kind && (isType || getFieldType(item) === 'object');
};

/**
 * Get the nested holder the field group actions of the selected node apply to: a selected field or
 * variable type that can be grouped, or the holder of a selected nested group. The top-level fields
 * have actions of their own.
 * @param {Record<string, any>} root Collection, collection file or singleton holding the fields.
 * @param {FieldNode | undefined} node Node selected.
 * @returns {Record<string, any> | undefined} Holder, or `undefined` if the node has none.
 */
export const getNestedGroupingHolder = (root, node) => {
  if (!node) {
    return undefined;
  }

  if (node.isGroup) {
    const parent = findFieldLocation(root, node.item)?.parent;

    return parent === root ? undefined : parent;
  }

  return canHaveFieldGroups(node) ? node.item : undefined;
};

/**
 * Check the name of a new field group.
 * @param {string} name Name.
 * @param {Record<string, any>} holder Holder of the fields.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, or `undefined` if the name can be
 * used.
 */
export const checkNewFieldGroupName = (name, holder) =>
  checkNewName(name, {
    takenNames: getTakenNames([getFieldGroupItems(holder)]),
    isValid: isValidName,
  });

/**
 * Create a field group from what the user has entered.
 * @param {object} args Arguments.
 * @param {string} args.name Name.
 * @param {string} [args.label] Label, left out if empty.
 * @param {any[]} [args.fields] Fields of the group.
 * @returns {Record<string, any>} Group.
 */
const createFieldGroup = ({ name, label, fields = [] }) => ({
  name,
  ...(label ? { label } : {}),
  fields,
});

/**
 * Put the fields of a holder in a field group, which replaces the `fields` option with the
 * `field_groups` option.
 * @param {Record<string, any>} holder Holder of the fields, a deep state.
 * @param {{ name: string, label?: string }} group Name and label of the group.
 * @returns {Record<string, any>} Group, as added to the holder.
 */
export const groupFields = (holder, { name, label }) => {
  const fields = Array.isArray(holder.fields) ? holder.fields : [];
  const group = createFieldGroup({ name, label, fields });

  if ('fields' in holder) {
    replaceOption(holder, 'fields', 'field_groups', [group]);
  } else {
    holder.field_groups = [group];
  }

  return holder.field_groups[0];
};

/**
 * Add a field group to a holder whose fields are already in groups.
 * @param {Record<string, any>} holder Holder of the fields, a deep state.
 * @param {{ name: string, label?: string }} group Name and label of the group.
 * @returns {Record<string, any>} Group, as added to the holder.
 */
export const addFieldGroup = (holder, { name, label }) => {
  holder.field_groups.push(createFieldGroup({ name, label }));

  return holder.field_groups.at(-1);
};

/**
 * Take the fields of a holder out of their field groups, which replaces the `field_groups` option
 * with the `fields` option. The groups are lost, along with their options, such as `hidden` and
 * `readonly`. Fields given along with the groups, which is an error, come first, as the CMS uses
 * those rather than the groups. A List field left without any field becomes a simple list, as an
 * empty list of them is an error.
 * @param {Record<string, any>} holder Holder of the fields, a deep state.
 */
export const ungroupFields = (holder) => {
  const fields = [...(Array.isArray(holder.fields) ? holder.fields : []), ...getTopFields(holder)];

  delete holder.fields;

  if (!fields.length && getFieldType(holder) === 'list') {
    delete holder.field_groups;
    fitFieldOptions(holder);
  } else {
    replaceOption(holder, 'field_groups', 'fields', fields);
  }
};

/**
 * Move a field to the end of another field group of the same holder.
 * @param {Record<string, any>} holder Holder of the fields, a deep state.
 * @param {Record<string, any>} field Field.
 * @param {string} groupName Name of the group to move it to.
 * @returns {Record<string, any> | undefined} Field, as added to the group, or `undefined` if it
 * isn’t in a group or the group doesn’t exist.
 */
export const moveFieldToGroup = (holder, field, groupName) => {
  const from = getFieldGroupItems(holder).find((group) => group.fields?.includes(field));
  const to = getFieldGroupItems(holder).find((group) => group.name === groupName);

  if (!from || !to || from === to) {
    return undefined;
  }

  from.fields.splice(from.fields.indexOf(field), 1);

  if (!Array.isArray(to.fields)) {
    to.fields = [];
  }

  to.fields.push(field);

  return to.fields.at(-1);
};
