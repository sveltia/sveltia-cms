import { isObject } from '@sveltia/utils/object';

import { stripFieldTagPrefix } from '$lib/services/common/template/utils';
import {
  parseFieldConfig,
  parseFields,
  parseVariableTypes,
} from '$lib/services/config/parser/fields/registry';
import { checkObjectDefault } from '$lib/services/config/parser/utils/defaults';
import { findFields, getSubFields } from '$lib/services/config/parser/utils/fields';
import {
  checkFieldReferences,
  checkThumbnailField,
} from '$lib/services/config/parser/utils/references';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { BUILTIN_FIELD_TYPES } from '$lib/services/contents/fields';
import { hasCondition } from '$lib/services/contents/fields/condition-shape';
import { isExpandedDateTimeField } from '$lib/services/contents/fields/date-time/properties';
import { isNumeric } from '$lib/services/utils/number';

/**
 * @import {
 * ComplexListFieldBaseProps,
 * Field,
 * ListField,
 * ListFieldWithSubField,
 * ListFieldWithSubFields,
 * ListFieldWithTypes,
 * ListFieldSortOptions,
 * RelationField,
 * SelectField,
 * StringField,
 * VariableFieldType,
 * } from '$lib/types/public';
 * @import {
 * ConfigParserCollectors,
 * ConfigParserContext,
 * FieldParserArgs,
 * } from '$lib/types/private';
 */

/**
 * Field types that can hold the key of a List field item stored as a map, as each of them has a
 * single string value.
 */
const MAP_KEY_FIELD_TYPES = ['string', 'relation', 'select'];

/**
 * Field types whose values have no order to sort the items of a List field by.
 */
const UNSORTABLE_FIELD_TYPES = [
  'code',
  'file',
  'image',
  'keyvalue',
  'list',
  'map',
  'markdown',
  'object',
  'richtext',
  'video',
];

/**
 * Check if the field type is valid for a List field’s variable type.
 * @param {string} fieldType Field type.
 * @param {ConfigParserContext} context Context.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @returns {boolean} Whether the field type is valid.
 */
export const checkFieldType = (fieldType, context, collectors) => {
  if (fieldType !== 'object') {
    addMessage({
      strKey: 'invalid_list_variable_type',
      context,
      values: { widget: fieldType },
      collectors,
    });

    return false;
  }

  return true;
};

/**
 * Field types whose value is an object, so a List field with one of them as its single `field`
 * holds objects rather than plain values.
 */
const OBJECT_FIELD_TYPES = ['keyvalue', 'object'];

/**
 * Check the shape of the `default` option, which depends on how the field is configured. The JSON
 * schema only ensures it’s an array of strings or objects; what’s checked here is whether each item
 * is what the field holds: a plain value for a simple list or a list with a single `field` of a
 * plain type, an object with known properties for a list with `fields`, and an object naming one
 * of the `types` for a list with variable types. A mismatched item would be dropped or saved as-is,
 * so the user would find nothing or something unexpected in a new entry.
 * @param {FieldParserArgs} args Arguments.
 */
export const checkDefaultValue = ({ config, context, collectors }) => {
  const { default: defaultValue } = /** @type {ListField} */ (config);
  const { field: subfield } = /** @type {ListFieldWithSubField} */ (config);
  const { fields: subfields } = /** @type {ListFieldWithSubFields} */ (config);
  const { types, typeKey = 'type' } = /** @type {ListFieldWithTypes} */ (config);

  if (!Array.isArray(defaultValue)) {
    return;
  }

  /** @type {any[]} */ (defaultValue).forEach((item) => {
    if (!subfields && !types) {
      // A simple list holds plain values; so does a list whose single `field` is a plain type. A
      // custom field type can hold anything, so it’s left alone
      const { widget: subfieldType = 'string' } = subfield ?? {};

      const holdsObjects =
        !!subfield &&
        (OBJECT_FIELD_TYPES.includes(subfieldType) ||
          !(/** @type {string[]} */ (BUILTIN_FIELD_TYPES).includes(subfieldType)));

      if (isObject(item) && !holdsObjects) {
        addMessage({ strKey: 'list_field_invalid_default_object', context, collectors });
      }

      return;
    }

    if (!isObject(item)) {
      addMessage({
        strKey: 'list_field_invalid_default_item',
        values: { value: String(item) },
        context,
        collectors,
      });

      return;
    }

    checkObjectDefault({
      value: item,
      fields: subfields,
      types,
      typeKey,
      strKeyBase: 'list_field',
      context,
      collectors,
    });
  });
};

/**
 * Check the `map_key_field` option, which names the subfield whose value becomes the key of each
 * item when the list is stored as a map. The subfield has to be a required String, Relation or
 * Select field that exists in every locale, and with variable types, every type has to have it, or
 * some items would have no key. A Relation or Select field can’t take multiple values, which can’t
 * make a single key, and a Select field’s options must have string values, as a key read back from
 * a file is always a string. A list of plain values or with a single `field` has no subfields to
 * take a key from.
 * @param {FieldParserArgs} args Arguments.
 * @see https://github.com/sveltia/sveltia-cms/issues/1077
 * @see https://github.com/sveltia/sveltia-cms/issues/1082
 */
export const checkMapKeyField = ({ config, context, collectors }) => {
  const { fields: subfields } = /** @type {ListFieldWithSubFields} */ (config);
  const { types } = /** @type {ListFieldWithTypes} */ (config);

  const { map_key_field: name } = /** @type {ListFieldWithSubFields | ListFieldWithTypes} */ (
    config
  );

  // A value of another type is reported against the JSON schema
  if (typeof name !== 'string' || !name) {
    return;
  }

  if (!subfields && !types) {
    addMessage({ strKey: 'list_field_map_key_no_subfields', context, collectors });

    return;
  }

  /**
   * Check the key subfield among the given fields.
   * @param {Field[]} fields Subfields of the list, or of one of its types.
   * @param {string} [type] Name of the variable type, if any.
   */
  const checkSubFields = (fields, type) => {
    const subfield = fields.find((field) => field.name === name);

    if (!subfield) {
      addMessage({
        strKey: type ? 'list_field_map_key_missing_in_type' : 'list_field_map_key_not_found',
        values: { name, type },
        context,
        collectors,
      });

      return;
    }

    const { widget: fieldType = 'string', i18n } = subfield;
    const { required = true } = /** @type {StringField} */ (subfield);

    if (!MAP_KEY_FIELD_TYPES.includes(fieldType)) {
      addMessage({
        strKey: 'list_field_map_key_invalid_type',
        values: { name, widget: fieldType },
        context,
        collectors,
      });
    }

    if (/** @type {RelationField | SelectField} */ (subfield).multiple === true) {
      addMessage({
        strKey: 'list_field_map_key_multiple',
        values: { name },
        context,
        collectors,
      });
    }

    const { options } = /** @type {SelectField} */ (subfield);

    // Options of another type are reported against the JSON schema
    if (
      fieldType === 'select' &&
      Array.isArray(options) &&
      options.some((option) => typeof (isObject(option) ? option.value : option) !== 'string')
    ) {
      addMessage({
        strKey: 'list_field_map_key_option_not_string',
        values: { name },
        context,
        collectors,
      });
    }

    // An item can’t be saved without a key, so the subfield can’t be optional in any locale
    if (required !== true) {
      addMessage({
        strKey: 'list_field_map_key_not_required',
        values: { name },
        context,
        collectors,
      });
    }

    // The value of a hidden subfield isn’t saved, which would leave the item without a key
    if (hasCondition(subfield)) {
      addMessage({
        strKey: 'list_field_map_key_conditional',
        values: { name },
        context,
        collectors,
      });
    }

    // A subfield that only exists in the default locale would leave the items in the other locales
    // without a key
    if (i18n === false || i18n === 'none') {
      addMessage({
        strKey: 'list_field_map_key_not_localized',
        values: { name },
        context,
        collectors,
      });
    }
  };

  if (subfields) {
    checkSubFields(subfields);
  } else {
    types.forEach(({ name: type, fields = [] }) => checkSubFields(fields, type));
  }
};

/**
 * Check the `sort_by` option. A list with `fields` or `types` names the subfield to sort by, while
 * a list without subfields or with a single `field` is sorted by its items. Either way, the values
 * sorted by need to have an order.
 * @param {FieldParserArgs} args Arguments.
 * @see https://github.com/sveltia/sveltia-cms/issues/1287
 */
export const checkSortBy = ({ config, context, collectors }) => {
  const { sort_by: sortBy } = /** @type {{ sort_by?: ListFieldSortOptions }} */ (config);
  const { field: subfield } = /** @type {ListFieldWithSubField} */ (config);
  const { fields: subfields } = /** @type {ListFieldWithSubFields} */ (config);
  const { types } = /** @type {ListFieldWithTypes} */ (config);

  // A value of another type is reported against the JSON schema
  if (!isObject(sortBy)) {
    return;
  }

  const { field: keyPath } = /** @type {ListFieldSortOptions} */ (sortBy);

  /**
   * Report a field whose values can’t be sorted.
   * @param {Field} fieldConfig Field configuration.
   * @param {string} name Name or key path of the field.
   */
  const checkType = (fieldConfig, name) => {
    const { widget: fieldType = 'string' } = fieldConfig;

    // A DateTime field with the `fields` option is an Object field holding a date
    if (UNSORTABLE_FIELD_TYPES.includes(fieldType) && !isExpandedDateTimeField(fieldConfig)) {
      addMessage({
        strKey: 'list_field_sort_by_invalid_type',
        values: { name, widget: fieldType },
        context,
        collectors,
      });
    } else if (/** @type {RelationField | SelectField} */ (fieldConfig).multiple === true) {
      addMessage({
        strKey: 'list_field_sort_by_multiple',
        values: { name },
        context,
        collectors,
      });
    }
  };

  if (!subfields && !types) {
    if (keyPath !== undefined) {
      addMessage({ strKey: 'list_field_sort_by_field_not_allowed', context, collectors });
    } else if (subfield) {
      checkType(subfield, subfield.name);
    }

    return;
  }

  if (typeof keyPath !== 'string' || !keyPath) {
    addMessage({ strKey: 'list_field_sort_by_no_field', context, collectors });

    return;
  }

  const fields = getSubFields(config);

  checkFieldReferences({ option: 'sort_by.field', keyPaths: keyPath, fields, context, collectors });

  const segments = stripFieldTagPrefix(keyPath).split('.');

  // A key path can’t go through a List field without an item index, as there’s no single value
  const listIndex = segments.findIndex(
    (segment, index) =>
      index < segments.length - 1 &&
      !isNumeric(segment) &&
      !isNumeric(segments[index + 1]) &&
      findFields(fields, segments.slice(0, index + 1).join('.')).some(
        ({ widget }) => widget === 'list',
      ),
  );

  const target = findFields(
    fields,
    segments.slice(0, listIndex === -1 ? segments.length : listIndex + 1).join('.'),
  ).find(
    (fieldConfig) =>
      UNSORTABLE_FIELD_TYPES.includes(fieldConfig.widget ?? 'string') ||
      /** @type {SelectField} */ (fieldConfig).multiple === true,
  );

  if (target) {
    checkType(target, keyPath);
  }
};

/**
 * Parse and validate a List field configuration.
 * @param {FieldParserArgs} args Arguments.
 */
export const parseListFieldConfig = (args) => {
  const { config, context, collectors } = args;
  const { field: subfield } = /** @type {ListFieldWithSubField} */ (config);
  const { fields: subfields } = /** @type {ListFieldWithSubFields} */ (config);
  const { types } = /** @type {ListFieldWithTypes} */ (config);
  const { thumbnail } = /** @type {ComplexListFieldBaseProps} */ (config);
  const { typedKeyPath } = context;

  // Validate mutually exclusive options
  if ((subfield && subfields) || (subfield && types) || (subfields && types)) {
    addMessage({
      strKey: 'invalid_list_field',
      context,
      collectors,
    });

    return;
  }

  // An empty list of subfields or variable types makes every item an empty object. A list without
  // any of the options is a plain list of strings, so only an explicit empty list is a mistake
  if (subfields?.length === 0 || types?.length === 0) {
    addMessage({ strKey: 'list_field_no_subfields', context, collectors });

    return;
  }

  checkDefaultValue(args);
  checkMapKeyField(args);
  checkSortBy(args);

  // The `thumbnail` option names a subfield of an item, or the single subfield
  checkThumbnailField({ thumbnail, fields: getSubFields(config), context, collectors });

  // Handle single subfield
  if (subfield) {
    parseFieldConfig({
      config: subfield,
      context: { ...context, typedKeyPath: `${typedKeyPath}.*` },
      collectors,
      isSingleSubField: true,
    });
  }

  // Handle subfields
  if (subfields) {
    parseFields(subfields, { ...context, typedKeyPath: `${typedKeyPath}.*` }, collectors);
  }

  // Handle variable types
  parseVariableTypes({
    types,
    typeKeyPath: `${typedKeyPath}.*`,
    context,
    collectors,
    /**
     * Check if the variable type is an Object field, the only type a List field supports.
     * @param {VariableFieldType} type Variable type.
     * @param {ConfigParserContext} newContext Context of the type.
     * @returns {boolean} Whether the type is valid.
     */
    checkType: ({ widget: fieldType = 'object' }, newContext) =>
      checkFieldType(fieldType, newContext, collectors),
  });
};
