import { isObject } from '@sveltia/utils/object';

import { forEachFieldHolder } from '$lib/services/config/field-holders';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { FIELD_HOLDER_TYPES } from '$lib/services/contents/fields';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 * @import { CmsConfig, FieldsetInclude } from '$lib/types/public';
 */

/**
 * @typedef {object} ExpansionArgs
 * @property {Record<string, any>} fieldsets Fieldsets, keyed by name.
 * @property {string[]} [path] Names of the fieldsets being included, from the outermost one, which
 * tells a fieldset that includes itself.
 * @property {boolean} [isFieldset] Whether the list is the last fieldset of the path itself, as
 * opposed to a list of subfields or variable types written in one of its fields.
 * @property {Record<string, any>} [holder] Field the list is an option of. `undefined` for the list
 * of a collection or file.
 * @property {boolean} [isTypeList] Whether the list holds variable types rather than fields.
 * @property {ConfigParserContext} context Context of the list, for the error messages.
 * @property {ConfigParserCollectors} [collectors] Collectors, or `undefined` to leave the errors
 * out.
 */

/**
 * Check whether an item of a list of fields or variable types includes a fieldset. An item with a
 * name is a field, for which `include` may be an option of a custom field type.
 * @param {any} item Item.
 * @returns {item is FieldsetInclude} Result.
 */
export const isFieldsetInclude = (item) =>
  isObject(item) && typeof item.include === 'string' && !('name' in item);

/**
 * Get an item of a fieldset as it can be put in place of an include. A field without a type is a
 * String field, but among the properties of an SEO field, it would be taken for a property.
 * @param {any} item Item.
 * @param {any} holder Field, or anything else, whose list has the include.
 * @returns {any} Item, with a type if needed.
 */
export const fitIncludedItem = (item, holder) =>
  holder?.widget === 'seo' && isObject(item) && !('widget' in item) && !isFieldsetInclude(item)
    ? { ...item, widget: 'string' }
    : item;

/**
 * Report an error found while replacing the includes.
 * @param {string} strKey I18n string key of the message.
 * @param {Record<string, string>} values Values for the message.
 * @param {ExpansionArgs} args Arguments.
 */
const addError = (strKey, values, { context, collectors }) => {
  if (collectors) {
    addMessage({ strKey, values, context, collectors });
  }
};

/**
 * Find the items of a fieldset to include, and report one that doesn’t exist or includes itself.
 * @param {string} name Fieldset name.
 * @param {ExpansionArgs} args Arguments.
 * @returns {any[]} Items, or an empty list if there’s nothing to include.
 */
const getFieldset = (name, args) => {
  const { fieldsets, path = [] } = args;

  // A name like `constructor` mustn’t pick up the `Object.prototype` member of the same name
  if (!Object.hasOwn(fieldsets, name)) {
    addError('fieldset_not_found', { name }, args);

    return [];
  }

  if (path.includes(name)) {
    addError('circular_fieldset', { path: [...path, name].join(' → ') }, args);

    return [];
  }

  const items = fieldsets[name];

  // Anything but a list has been reported against the JSON schema
  return Array.isArray(items) ? items : [];
};

/**
 * Check whether an item can be used as a variable type. The JSON schema has checked the types
 * written in the `types` option, but not those that come from a fieldset, whose items are fields:
 * only an Object field with subfields has what a type needs.
 * @param {any} item Item.
 * @param {ExpansionArgs} args Arguments.
 * @returns {boolean} Result. `false` is reported.
 */
const checkIncludedType = (item, args) => {
  const { path = [], isFieldset = false, isTypeList = false } = args;

  if (
    !isFieldset ||
    !isTypeList ||
    !isObject(item) ||
    (item.widget === 'object' && Array.isArray(item.fields))
  ) {
    return true;
  }

  const [fieldset] = path.slice(-1);

  addError('fieldset_invalid_type', { fieldset, name: String(item.name) }, args);

  return false;
};

/**
 * Get the context of the subfields or variable types of an item.
 * @param {Record<string, any>} item Field or variable type.
 * @param {ExpansionArgs} args Arguments.
 * @returns {ConfigParserContext} Context, with the key path the configuration parser gives them.
 */
const getChildContext = ({ name, widget }, { context, isTypeList }) => {
  const { typedKeyPath } = context;

  if (isTypeList) {
    return { ...context, typedKeyPath: `${typedKeyPath}<${name}>` };
  }

  const ownKeyPath = typedKeyPath ? `${typedKeyPath}.${name}` : name;

  return { ...context, typedKeyPath: widget === 'list' ? `${ownKeyPath}.*` : ownKeyPath };
};

/**
 * Replace the includes in a list of fields or variable types, at any depth, with the items of the
 * fieldsets. The items get copies, as the rest of the configuration is prepared in place, e.g. the
 * Image fields expanded.
 * @param {any} items Fields or variable types, whose own lists are replaced in place.
 * @param {ExpansionArgs} args Arguments.
 * @returns {any} List without includes, or the value as is if it’s not a list, which has been
 * reported against the JSON schema.
 */
const expandItems = (items, args) => {
  if (!Array.isArray(items)) {
    return items;
  }

  const { path = [], holder, isFieldset = false, isTypeList = false } = args;

  return items.flatMap((item) => {
    if (isFieldsetInclude(item)) {
      return expandItems(structuredClone(getFieldset(item.include, args)), {
        ...args,
        path: [...path, item.include],
        isFieldset: true,
      });
    }

    if (!checkIncludedType(item, args)) {
      return [];
    }

    // A variable type has subfields whether or not it has the `widget` option. The `fields` option
    // of any other field type isn’t a list of subfields: an Image field’s one lists the properties
    // of the image, and a custom type can use it for anything
    if (isObject(item) && (isTypeList || FIELD_HOLDER_TYPES.includes(item.widget))) {
      const childArgs = {
        ...args,
        holder: item,
        isFieldset: false,
        isTypeList: false,
        context: getChildContext(item, args),
      };

      if ('fields' in item) {
        item.fields = expandItems(item.fields, childArgs);
      }

      if (!isTypeList && 'types' in item) {
        item.types = expandItems(item.types, { ...childArgs, isTypeList: true });
      }

      // The single subfield of a List field can’t be an include, as it’s not in a list
      if (isObject(item.field) && !isFieldsetInclude(item.field)) {
        [item.field] = expandItems([item.field], childArgs);
      }
    }

    return [isFieldset ? fitIncludedItem(item, holder) : item];
  });
};

/**
 * Replace the includes in the fields of the collections, collection files and singletons with the
 * items of the fieldsets, then remove the `fieldsets` option, in place, so everything that reads
 * the configuration from there only finds fields.
 * @param {CmsConfig} cmsConfig Configuration, cleared of its empty values. It must be a copy of the
 * one given by the user.
 * @param {ConfigParserCollectors} [collectors] Collectors. If omitted, errors aren’t reported, as
 * for the public part of a configuration, whose fieldsets may be in the private configuration file.
 */
export const expandConfigFieldsets = (cmsConfig, collectors) => {
  const config = /** @type {Record<string, any>} */ (cmsConfig);
  // Anything but a map has been reported against the JSON schema
  const fieldsets = isObject(config.fieldsets) ? config.fieldsets : {};

  forEachFieldHolder(config, (holder, context) => {
    if ('fields' in holder) {
      holder.fields = expandItems(holder.fields, { fieldsets, context, collectors });
    }
  });

  delete config.fieldsets;
};
