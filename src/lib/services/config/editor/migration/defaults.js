/**
 * Decide whether the content migration can fill in the default value of a new field, and prepare
 * its configuration to do so.
 */

import { isObject } from '@sveltia/utils/object';

import { expandDateTimeFieldList } from '$lib/services/config/date-time-fields';
import {
  getChildNodes,
  getFieldNodes,
  getListNodes,
  getShape,
  getSingleNodes,
  getTypeNodes,
} from '$lib/services/config/editor/migration/tree';
import { cloneConfig } from '$lib/services/config/editor/session';
import { isFieldsetInclude } from '$lib/services/config/fieldset-include';
import { expandImageFieldList } from '$lib/services/config/image-fields';
import { expandSeoFieldList, isOrdinaryField } from '$lib/services/config/seo-fields';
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
 * object or list item gives the subfields their default values as well, and so do the properties of
 * an SEO, Image or DateTime field.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Node of the field.
 * @returns {boolean} Result.
 */
const hasDynamicValue = (config, node) =>
  hasDynamicDefault(node.item) ||
  (Array.isArray(node.item.fields) &&
    node.item.fields.some((item) => isObject(item) && hasDynamicDefault(item))) ||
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
 * @returns {Record<string, any>} Field.
 */
const mergeField = (config, node) => {
  const shape = getShape(node);
  const field = cloneConfig(node.item);
  /**
   * Resolve the nodes of some fields.
   * @param {FieldNode[]} nodes Nodes.
   * @returns {Record<string, any>[]} Fields.
   */
  const mergeAll = (nodes) => nodes.map((child) => mergeField(config, child));

  if (node.item.widget === 'seo') {
    // An SEO field lists its properties along with its fields, which can be includes
    if (Array.isArray(node.item.fields)) {
      field.fields = node.item.fields.flatMap((item) =>
        isFieldsetInclude(item) || isOrdinaryField(item)
          ? mergeAll(getListNodes(config, [item], { holder: node.item, includes: node.includes }))
          : [cloneConfig(item)],
      );
    }
  } else if (shape === 'object' || shape === 'list:fields') {
    field.fields = mergeAll(getFieldNodes(config, node.item, node.includes));
    delete field.field_groups;
  } else if (shape === 'list:field') {
    [field.field] = mergeAll(getSingleNodes(config, node));
  } else if (shape === 'types' || shape === 'list:types') {
    field.types = mergeAll(getTypeNodes(config, node));
  }

  return field;
};

/**
 * Get the configuration of a field the way the CMS uses it: with its fieldsets included, its field
 * groups merged, and the SEO fields, and the Image and DateTime fields with the `fields` option,
 * expanded into Object or List fields, as when the configuration is checked.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Node of the field.
 * @returns {Field} Field.
 */
export const resolveField = (config, node) => {
  const fields = [mergeField(config, node)];

  // The same order as in `checkConfig()`, each going through the subfields
  expandSeoFieldList(fields);
  expandImageFieldList(fields, { cmsConfig: /** @type {any} */ (config) });
  expandDateTimeFieldList(fields);

  return /** @type {Field} */ (fields[0]);
};
