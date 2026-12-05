import { isObject } from '@sveltia/utils/object';

import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { DOCS_BASE_URL } from '$lib/services/app';
import { getRawConfigSchema } from '$lib/services/config/schema/loader';
import { BUILTIN_FIELD_TYPES } from '$lib/services/contents/fields';

/**
 * Node of the field tree: a field, or a variable type of a List or Object field.
 * @typedef {object} FieldNode
 * @property {Record<string, any>} item Field or variable type, a deep state.
 * @property {boolean} isType Whether the item is a variable type.
 */

/**
 * Field types that can have subfields.
 */
export const PARENT_FIELD_TYPES = ['list', 'object'];

/**
 * Get the type of a field. A field without one is a String field.
 * @param {Record<string, any>} field Field.
 * @returns {string} Field type.
 */
export const getFieldType = (field) =>
  typeof field.widget === 'string' && field.widget ? field.widget : 'string';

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
  BUILTIN_FIELD_TYPES.includes(type) ? `${DOCS_BASE_URL}/fields/${type}` : undefined;

/**
 * Get the definitions of the built-in field types in the JSON schema, keyed by field type. List and
 * Object fields have more than one, and are left out.
 * @returns {Record<string, string>} Definition names, e.g. `{ string: 'StringField' }`.
 */
const getSimpleFieldDefinitions = () => {
  const definitions = getRawConfigSchema()?.definitions ?? {};
  /** @type {Record<string, string>} */
  const map = {};

  ['VisibleField', 'HiddenField'].forEach((groupName) => {
    const group = definitions[groupName];
    /** @type {Record<string, any>[]} */
    const members = group?.anyOf ?? [group];

    members.forEach((member) => {
      const name = String(member?.$ref ?? '').replace('#/definitions/', '') || groupName;
      const type = definitions[name]?.properties?.widget?.const;

      if (typeof type === 'string') {
        map[type] = name;
      }
    });
  });

  return map;
};

/**
 * Get the name of the JSON schema definition describing a field or variable type, which the editor
 * builds its settings form from.
 * @param {FieldNode} node Node.
 * @returns {string} Definition name.
 */
export const getFieldDefinition = ({ item, isType }) => {
  if (isType) {
    return 'VariableFieldType';
  }

  const type = getFieldType(item);

  if (type === 'list') {
    if (item.types) {
      return 'ListFieldWithTypes';
    }

    if (item.field) {
      return 'ListFieldWithSubField';
    }

    return item.fields ? 'ListFieldWithSubFields' : 'SimpleListField';
  }

  if (type === 'object') {
    return item.types ? 'ObjectFieldWithTypes' : 'ObjectFieldWithSubFields';
  }

  return getSimpleFieldDefinitions()[type] ?? 'CustomField';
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
  const definition = getRawConfigSchema()?.definitions?.[definitionName];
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
 * Object field, on whether it has subfields or variable types: remove the options the definition
 * doesn’t take and add those it requires.
 * @param {Record<string, any>} field Field.
 */
export const fitFieldOptions = (field) => {
  const definitionName = getFieldDefinition({ item: field, isType: false });
  /** @type {Record<string, any> | undefined} */
  const properties = getRawConfigSchema()?.definitions?.[definitionName]?.properties;

  // A custom type takes any option, and so does every type when the app was built without the
  // schema, so nothing can be removed
  if (definitionName !== 'CustomField' && properties) {
    Object.keys(field).forEach((key) => {
      if (!(key in properties)) {
        delete field[key];
      }
    });
  }

  addRequiredOptions(field, definitionName);
};

/**
 * Change the type of a field, removing the options the new type doesn’t take and adding those it
 * requires. Subfields and variable types are kept when the new type can have them.
 * @param {Record<string, any>} field Field.
 * @param {string} type New field type.
 */
export const changeFieldType = (field, type) => {
  field.widget = type;

  // An Object field can’t have a single subfield, so a List field’s one becomes the first of its
  // subfields rather than being removed
  if (type === 'object' && isObject(field.field) && !field.fields && !field.types) {
    field.fields = [field.field];
    delete field.field;
  }

  // A List field without subfields is a plain list, while an empty list of them is an error
  if (type === 'list') {
    ['fields', 'types'].forEach((key) => {
      if (Array.isArray(field[key]) && !field[key].length) {
        delete field[key];
      }
    });
  }

  fitFieldOptions(field);
};
