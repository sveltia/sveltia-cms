import { isObject } from '@sveltia/utils/object';

import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { DOCS_BASE_URL } from '$lib/services/app';
import { isFieldItem } from '$lib/services/config/editor/properties';
import { findMemberDefinition, getSchemaDefinitions } from '$lib/services/config/editor/schema';
import { fitIncludedItem } from '$lib/services/config/fieldset-include';
import {
  BUILTIN_FIELD_TYPES,
  FIELD_HOLDER_TYPES,
  PARENT_FIELD_TYPES,
} from '$lib/services/contents/fields';

/**
 * @import { BuiltInFieldType } from '$lib/types/public';
 */

/**
 * Node of the field tree: a field, or a variable type of a List or Object field, or a fieldset
 * include standing for any number of them, or a field group holding fields.
 * @typedef {object} FieldNode
 * @property {Record<string, any>} item Field, variable type, fieldset include or field group, a
 * deep state.
 * @property {boolean} isType Whether the item is in a list of variable types.
 * @property {boolean} [isGroup] Whether the item is a field group, in the `field_groups` option of
 * a collection, collection file, singleton, List or Object field, or variable type.
 */

/**
 * Field types whose `fields` option lists properties rather than subfields, though the list of an
 * SEO field can have fields as well.
 * @type {string[]}
 */
export const PROPERTY_LIST_FIELD_TYPES = ['datetime', 'image', 'seo'];

/**
 * Get the type of a field. A field without one is a String field.
 * @param {Record<string, any>} field Field.
 * @returns {string} Field type.
 */
export const getFieldType = (field) =>
  typeof field.widget === 'string' && field.widget ? field.widget : 'string';

/**
 * Check whether an item in the `fields` option of a field is a property rather than a field: a name
 * or an object without a type in an SEO field, which lists its properties along with any ordinary
 * fields.
 * @param {Record<string, any>} holder Collection, file, field or variable type holding the list.
 * @param {any} item Item of the list.
 * @returns {boolean} Result.
 */
export const isPropertyItem = (holder, item) => holder.widget === 'seo' && !isFieldItem(item);

/**
 * Get the kind of children a node in the field tree has: the variable types of a List or Object
 * field, the single subfield of a List field, the field groups of a List or Object field or a
 * variable type, or the subfields of any of them, including the ordinary fields of an SEO field.
 * Only a list of variable types, field groups or subfields, or an object as the single subfield,
 * counts, and they’re looked for in that order, so the tree, the settings form and the editing
 * functions agree on what a field holds even when its options are invalid or conflicting. As at the
 * top level, field groups come before subfields.
 * @param {FieldNode} node Node.
 * @returns {'types' | 'field' | 'field_groups' | 'fields' | undefined} Key of the children, or
 * `undefined` if the node has none, or can’t have any.
 */
export const getChildKind = ({ item, isType, isGroup = false }) => {
  if (!isType && !isGroup) {
    if (!FIELD_HOLDER_TYPES.includes(getFieldType(item))) {
      return undefined;
    }

    if (Array.isArray(item.types)) {
      return 'types';
    }

    if (isObject(item.field)) {
      return 'field';
    }
  }

  if (
    !isGroup &&
    Array.isArray(item.field_groups) &&
    (isType || PARENT_FIELD_TYPES.includes(getFieldType(item)))
  ) {
    return 'field_groups';
  }

  return Array.isArray(item.fields) ? 'fields' : undefined;
};

/**
 * Get the field types a field can be changed to: the built-in ones and those registered with
 * `CMS.registerFieldType()`, along with the field’s own type if it’s neither, e.g. a custom type
 * the configuration uses before its script is loaded.
 * @param {string} [currentType] Type of the field being edited.
 * @returns {string[]} Field types.
 */
export const getFieldTypeOptions = (currentType) => {
  const types = [...BUILTIN_FIELD_TYPES, ...customFieldTypeRegistry.keys()];

  if (currentType && !types.includes(currentType)) {
    types.push(currentType);
  }

  return types;
};

/**
 * Material Symbols icons of the built-in field types, shown in the field tree. Markdown is an alias
 * of RichText, so they share one.
 * @type {Record<string, string>}
 */
const FIELD_TYPE_ICONS = {
  boolean: 'toggle_on',
  code: 'code',
  color: 'palette',
  compute: 'function',
  datetime: 'calendar_month',
  file: 'draft',
  hidden: 'visibility_off',
  image: 'image',
  keyvalue: 'dictionary',
  list: 'list',
  map: 'map',
  markdown: 'article',
  number: 'numbers',
  object: 'data_object',
  relation: 'link',
  richtext: 'article',
  select: 'arrow_drop_down_circle',
  seo: 'travel_explore',
  string: 'text_fields',
  text: 'notes',
  uuid: 'fingerprint',
};

/**
 * Get the icon of a field type: one for each built-in type, and a puzzle piece for a custom one.
 * @param {string} type Field type.
 * @returns {string} Material Symbols icon name.
 */
export const getFieldTypeIcon = (type) =>
  Object.hasOwn(FIELD_TYPE_ICONS, type) ? FIELD_TYPE_ICONS[type] : 'extension';

/**
 * Get the URL of the documentation of a field type, e.g. `https://sveltiacms.app/docs/fields/string`
 * for the String field. Only the built-in types have a page.
 * @param {string} type Field type.
 * @returns {string | undefined} URL, or `undefined` for a custom type.
 */
export const getFieldTypeDocsURL = (type) =>
  BUILTIN_FIELD_TYPES.includes(/** @type {BuiltInFieldType} */ (type))
    ? `${DOCS_BASE_URL}/fields/${type}`
    : undefined;

/**
 * Get the name of the JSON schema definition describing a field, variable type or field group,
 * which the editor builds its settings form from.
 * @param {FieldNode} node Node.
 * @returns {string} Definition name.
 */
export const getFieldDefinition = ({ item, isType, isGroup = false }) => {
  if (isGroup) {
    return 'FieldGroup';
  }

  if (isType) {
    return 'VariableFieldType';
  }

  const type = getFieldType(item);
  const childKind = getChildKind({ item, isType: false });

  if (type === 'list') {
    if (childKind === 'types') {
      return 'ListFieldWithTypes';
    }

    if (childKind === 'field') {
      return 'ListFieldWithSubField';
    }

    if (childKind === 'field_groups') {
      return 'ListFieldWithFieldGroups';
    }

    return childKind === 'fields' ? 'ListFieldWithSubFields' : 'SimpleListField';
  }

  if (type === 'object') {
    if (childKind === 'field_groups') {
      return 'ObjectFieldWithFieldGroups';
    }

    return childKind === 'types' ? 'ObjectFieldWithTypes' : 'ObjectFieldWithSubFields';
  }

  // List and Object fields, which have more than one definition, are handled above
  return findMemberDefinition(['VisibleField', 'HiddenField'], 'widget', type) ?? 'CustomField';
};

/**
 * Get an empty value for a required option, which the user then fills in. Validation reports an
 * empty string, so a missing value isn’t saved unnoticed.
 * @param {Record<string, any> | undefined} schema Schema of the option.
 * @returns {any} Value.
 */
const getEmptyValue = (schema) => {
  const type = schema?.type ?? schema?.anyOf?.[0]?.type;

  if (type === 'array') {
    return [];
  }

  if (type === 'object') {
    return {};
  }

  if (type === 'boolean') {
    return false;
  }

  if (type === 'number' || type === 'integer') {
    return 0;
  }

  return '';
};

/**
 * Add the options a field definition requires that a field lacks.
 * @param {Record<string, any>} field Field.
 * @param {string} definitionName Name of the definition in the JSON schema.
 */
const addRequiredOptions = (field, definitionName) => {
  const definition = getSchemaDefinitions()[definitionName];
  /** @type {string[]} */
  const required = definition?.required ?? [];

  required.forEach((key) => {
    if (!(key in field)) {
      field[key] = getEmptyValue(definition?.properties?.[key]);
    }
  });
};

/**
 * Create a field or variable type.
 * @param {object} args Arguments.
 * @param {string} args.name Name.
 * @param {string} [args.label] Label.
 * @param {string} [args.type] Field type. Ignored for a variable type.
 * @param {boolean} [args.isType] Whether to create a variable type of a List or Object field.
 * @returns {Record<string, any>} Field or variable type, with the options its type requires, empty.
 */
export const createField = ({ name, label, type = 'string', isType = false }) => {
  /** @type {Record<string, any>} */
  const item = { name, ...(label ? { label } : {}) };

  if (isType) {
    item.widget = 'object';
    item.fields = [];
  } else {
    item.widget = type;
    addRequiredOptions(item, getFieldDefinition({ item, isType }));
  }

  return item;
};

/**
 * Make the options of a field fit its definition, which depends on its type and, for a List or
 * Object field, on whether it has subfields, field groups or variable types: remove the options the
 * definition doesn’t take and add those it requires. The field groups of a List or Object field are
 * never removed, along with the `fields` option given with them, even if the options conflict.
 * @param {Record<string, any>} field Field.
 */
export const fitFieldOptions = (field) => {
  const definitionName = getFieldDefinition({ item: field, isType: false });
  /** @type {Record<string, any> | undefined} */
  const properties = getSchemaDefinitions()[definitionName]?.properties;

  // A custom type takes any option, and so does every type when the app was built without the
  // schema, so nothing can be removed
  if (definitionName !== 'CustomField' && properties) {
    /** @type {string[]} */
    let kept = [];

    if (PARENT_FIELD_TYPES.includes(getFieldType(field))) {
      kept = 'field_groups' in field ? ['field_groups', 'fields'] : ['field_groups'];
    }

    Object.keys(field).forEach((key) => {
      if (!(key in properties) && !kept.includes(key)) {
        delete field[key];
      }
    });
  }

  addRequiredOptions(field, definitionName);
};

/**
 * Make the `fields` option of a field fit its new type if either type lists properties there. The
 * fields are kept when both types can have them, without the properties of an SEO field. An SEO
 * field can’t have field groups, so the fields of the groups are listed in the `fields` option.
 * @param {Record<string, any>} field Field, still of the old type.
 * @param {string} type New field type.
 */
const fitFieldList = (field, type) => {
  const oldType = getFieldType(field);

  if (
    oldType === type ||
    !PROPERTY_LIST_FIELD_TYPES.some((name) => [oldType, type].includes(name))
  ) {
    return;
  }

  const grouped =
    type === 'seo' && PARENT_FIELD_TYPES.includes(oldType) && Array.isArray(field.field_groups);

  const allFields = [
    ...(Array.isArray(field.fields) ? field.fields : []),
    ...(grouped
      ? field.field_groups
          .filter(isObject)
          .flatMap((/** @type {any} */ group) => (Array.isArray(group.fields) ? group.fields : []))
      : []),
  ];

  const items = [oldType, type].every((name) => FIELD_HOLDER_TYPES.includes(name))
    ? allFields
        .filter((item) => !isPropertyItem(field, item))
        .map((item) => fitIncludedItem(item, { widget: type }))
    : [];

  if (grouped) {
    delete field.field_groups;
  }

  if (items.length) {
    field.fields = items;
  } else {
    delete field.fields;
  }
};

/**
 * Change the type of a field, removing the options the new type doesn’t take and adding those it
 * requires. Subfields, field groups and variable types are kept when the new type can have them.
 * @param {Record<string, any>} field Field.
 * @param {string} type New field type.
 */
export const changeFieldType = (field, type) => {
  // An Object or SEO field can’t have a single subfield, so a List field’s one becomes the first of
  // its subfields rather than being removed, unless the field also has a list of subfields or
  // field groups to keep
  if (
    ['object', 'seo'].includes(type) &&
    getChildKind({ item: field, isType: false }) === 'field'
  ) {
    if (!Array.isArray(field.fields) && !Array.isArray(field.field_groups)) {
      field.fields = [field.field];
    }

    delete field.field;
  }

  fitFieldList(field, type);
  field.widget = type;

  // A List field without subfields is a plain list, while an empty list of them is an error
  if (type === 'list') {
    ['fields', 'field_groups', 'types'].forEach((key) => {
      if (Array.isArray(field[key]) && !field[key].length) {
        delete field[key];
      }
    });
  }

  fitFieldOptions(field);
};
