/**
 * Decide whether the content migration can fill in the default value of a new field, and prepare
 * its configuration to do so.
 */

import {
  getChildNodes,
  getFieldNodes,
  getShape,
  getSingleNodes,
  getTypeNodes,
} from '$lib/services/config/editor/migration/tree';
import { cloneConfig } from '$lib/services/config/editor/session';
import { isAutoNowField } from '$lib/services/contents/fields/date-time/auto-now';

/**
 * @import { FieldNode } from '$lib/services/config/editor/migration/tree';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Field types whose value is generated when an entry is created or saved.
 */
const GENERATED_FIELD_TYPES = ['compute', 'uuid'];

/**
 * Check whether a value holds nothing.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isEmpty = (value) =>
  value === '' ||
  (Array.isArray(value) && !value.length) ||
  (value?.constructor === Object && !Object.keys(value).length);

/**
 * Check whether the default value of a field has a template tag, so it depends on when and by whom
 * the entry is created.
 * @param {Record<string, any>} item Field.
 * @returns {boolean} Result.
 */
const hasDynamicDefault = ({ default: value, default_localized: localized }) =>
  JSON.stringify([value, localized]).includes('{{');

/**
 * Check whether a field or anything below it has a default value with a template tag. Filling in an
 * object or list item gives the subfields their default values as well.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Node of the field.
 * @returns {boolean} Result.
 */
const hasDynamicValue = (config, node) =>
  hasDynamicDefault(node.item) ||
  getChildNodes(config, node).some((child) => hasDynamicValue(config, child));

/**
 * Check whether a new field has a value that’s the same for every entry: a static `default` of its
 * own, or for a required Object field, one of its subfields having one.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Node of the field.
 * @returns {boolean} Result.
 */
export const canFillField = (config, node) => {
  const { item } = node;
  const { widget = 'string', default: value, required = true, condition } = item;

  if (
    condition !== undefined ||
    item.on_demand ||
    GENERATED_FIELD_TYPES.includes(widget) ||
    item.auto_increment ||
    isAutoNowField(/** @type {Field} */ (item)) ||
    hasDynamicValue(config, node)
  ) {
    return false;
  }

  const optional = required === false || (Array.isArray(required) && !required.length);

  if (value !== undefined && value !== null) {
    return !(optional && isEmpty(value) && config.output?.omit_empty_optional_fields);
  }

  return (
    widget === 'object' &&
    getShape(node) === 'object' &&
    !optional &&
    getFieldNodes(config, item, node.includes).some((child) => canFillField(config, child))
  );
};

/**
 * Get a copy of the configuration of a field with its fieldsets included and field groups merged.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Node of the field.
 * @returns {Field} Field.
 */
export const resolveField = (config, node) => {
  const shape = getShape(node);
  const field = cloneConfig(node.item);

  /**
   * Resolve the fields of a holder.
   * @param {Record<string, any>} holder Holder.
   * @returns {Field[]} Fields.
   */
  const resolveFields = (holder) =>
    getFieldNodes(config, holder, node.includes).map((child) => resolveField(config, child));

  // An SEO field lists its properties along with its fields, so it’s left as is
  if (node.item.widget !== 'seo' && (shape === 'object' || shape === 'list:fields')) {
    field.fields = resolveFields(node.item);
    delete field.field_groups;
  } else if (shape === 'list:field') {
    [field.field] = getSingleNodes(config, node).map((child) => resolveField(config, child));
  } else if (shape === 'types' || shape === 'list:types') {
    field.types = getTypeNodes(config, node).map((child) => resolveField(config, child));
  }

  return /** @type {Field} */ (field);
};
