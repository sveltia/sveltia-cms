/**
 * The fields of a configuration as the CMS sees them, with the fieldsets included and the field
 * groups merged, while keeping the objects of the configuration they come from, which the
 * references are written to. Used to compare the configuration being edited with the one in the
 * file.
 */

import { isObject } from '@sveltia/utils/object';

import { getOrigin } from '$lib/services/config/editor/migration/origins';
import {
  fitIncludedItem,
  isFieldsetInclude,
  MAX_FIELDSET_DEPTH,
  MIN_FIELDSET_DEPTH,
} from '$lib/services/config/fieldset-include';

/**
 * Field or variable type.
 * @typedef {object} FieldNode
 * @property {Record<string, any>} item Field or variable type, as it’s used.
 * @property {Record<string, any>} raw The object in the configuration it comes from.
 * @property {string} name Name.
 * @property {string | undefined} origin ID given by `markOrigins()`.
 * @property {boolean} isType Whether it’s a variable type.
 * @property {{ name: string, maxDepth: any }[]} includes Fieldsets it has been included through.
 */

/**
 * How the value of a field is stored, as far as the fields below it are concerned.
 * @typedef {'object' | 'types' | 'list:simple' | 'list:field' | 'list:fields' | 'list:types'
 * | 'leaf'} FieldShape
 */

/**
 * Check whether an include can be expanded, the way the parser limits the fieldsets that include
 * themselves with the `max_depth` option.
 * @param {FieldNode['includes']} includes Fieldsets already entered.
 * @param {Record<string, any>} include Include.
 * @returns {boolean} Result.
 */
const canInclude = (includes, { include: name, max_depth: maxDepth }) => {
  const previous = includes.filter((entry) => entry.name === name);

  if (!previous.length) {
    return true;
  }

  // Any of the includes making up the loop ends it
  const loop = [
    ...includes.slice(includes.indexOf(/** @type {any} */ (previous.at(-1))) + 1),
    { maxDepth },
  ];

  /**
   * Check whether a value is a valid `max_depth` option.
   * @param {any} depth Value.
   * @returns {boolean} Result.
   */
  const isValid = (depth) =>
    Number.isInteger(depth) && depth >= MIN_FIELDSET_DEPTH && depth <= MAX_FIELDSET_DEPTH;

  return (
    previous.length < MAX_FIELDSET_DEPTH &&
    loop.some((entry) => isValid(entry.maxDepth)) &&
    !(isValid(maxDepth) && previous.length >= maxDepth)
  );
};

/**
 * Get the nodes of a list of fields or variable types, with the fieldsets included.
 * @param {Record<string, any>} config Configuration.
 * @param {any} list List. Anything else is taken as an empty one.
 * @param {object} [args] Arguments.
 * @param {Record<string, any>} [args.holder] Field holding the list.
 * @param {FieldNode['includes']} [args.includes] Fieldsets the list has been included through.
 * @param {boolean} [args.isType] Whether the list holds variable types.
 * @returns {FieldNode[]} Nodes. Items without a name are left out.
 */
export const getListNodes = (config, list, { holder, includes = [], isType = false } = {}) =>
  (Array.isArray(list) ? list : []).flatMap((raw) => {
    if (isFieldsetInclude(raw)) {
      const { include } = raw;

      return canInclude(includes, raw) && Object.hasOwn(config.fieldsets ?? {}, include)
        ? getListNodes(config, config.fieldsets[include], {
            holder,
            isType,
            includes: [...includes, { name: include, maxDepth: raw.max_depth }],
          })
        : [];
    }

    if (!isObject(raw)) {
      return [];
    }

    const item = /** @type {Record<string, any>} */ (
      includes.length ? fitIncludedItem(raw, holder) : raw
    );

    const { name } = item;

    return typeof name === 'string' && name
      ? [{ item, raw, name, origin: getOrigin(raw), isType, includes }]
      : [];
  });

/**
 * Get the fields of a collection, collection file, singleton, index file, Object or List field, or
 * variable type, which are in its `fields` or `field_groups` option.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} holder Holder.
 * @param {FieldNode['includes']} [includes] Fieldsets the holder has been included through.
 * @returns {FieldNode[]} Nodes.
 */
export const getFieldNodes = (config, holder, includes = []) => {
  const { fields, field_groups: groups } = holder;

  const lists = Array.isArray(fields)
    ? [fields]
    : (Array.isArray(groups) ? groups : []).map((group) => group?.fields);

  const nodes = lists.flatMap((list) => getListNodes(config, list, { holder, includes }));

  // The items of an SEO field without a type are properties rather than fields
  return holder.widget === 'seo' ? nodes.filter(({ item }) => 'widget' in item) : nodes;
};

/**
 * Get how the value of a field is stored.
 * @param {FieldNode} node Node.
 * @returns {FieldShape} Shape.
 */
export const getShape = ({ item, isType }) => {
  if (isType) {
    return 'object';
  }

  const { widget = 'string', types, field, fields, field_groups: groups } = item;

  if (widget === 'list') {
    if (Array.isArray(types)) {
      return 'list:types';
    }

    if (isObject(field)) {
      return 'list:field';
    }

    return Array.isArray(fields) || Array.isArray(groups) ? 'list:fields' : 'list:simple';
  }

  if (widget === 'object' || widget === 'seo') {
    return widget === 'object' && Array.isArray(types) ? 'types' : 'object';
  }

  return 'leaf';
};

/**
 * Get the single subfield of a List field.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Node of the list.
 * @returns {FieldNode[]} The subfield, or nothing if it has no name.
 */
export const getSingleNodes = (config, { item, includes }) =>
  getListNodes(config, [item.field], { includes });

/**
 * Get the variable types of a List or Object field.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Node of the field.
 * @returns {FieldNode[]} Types.
 */
export const getTypeNodes = (config, { item, includes }) =>
  getListNodes(config, item.types, { includes, isType: true });

/**
 * Get the nodes directly below a node: its subfields, single subfield or variable types.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Node.
 * @returns {FieldNode[]} Nodes.
 */
export const getChildNodes = (config, node) => {
  const shape = getShape(node);

  if (shape === 'object' || shape === 'list:fields') {
    return getFieldNodes(config, node.item, node.includes);
  }

  if (shape === 'list:field') {
    return getSingleNodes(config, node);
  }

  return shape === 'types' || shape === 'list:types' ? getTypeNodes(config, node) : [];
};
