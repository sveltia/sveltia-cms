import { isObject } from '@sveltia/utils/object';

import { hasComparison } from '$lib/services/common/view';
import { getListFieldInfo } from '$lib/services/contents/fields/list/helpers';

/**
 * @import { Field, ListField, ViewFilter } from '$lib/types/public';
 */

/**
 * Field types whose values can be offered as the choices of a value filter. The values of the other
 * types are too long, too many or too varied to pick from.
 */
const VALUE_FILTER_FIELD_TYPES = ['boolean', 'list', 'relation', 'select', 'string'];

/**
 * Check whether a `view_filters` item is a value filter: one with nothing but a field to filter by,
 * whose choices are the values the entries have for that field. An item with a `pattern` or a
 * comparison option is a fixed filter instead.
 * @param {unknown} option List item.
 * @returns {option is ViewFilter} Result.
 * @see https://github.com/decaporg/decap-cms/issues/7961
 */
export const isValueFilter = (option) => {
  if (!isObject(option)) {
    return false;
  }

  const filter = /** @type {ViewFilter} */ (option);

  return (
    typeof filter.field === 'string' &&
    !!filter.field &&
    filter.pattern === undefined &&
    !hasComparison(filter)
  );
};

/**
 * Check whether a field can be used for a value filter. A List field has to be a simple one, as an
 * item with subfields isn’t a single value.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const isValueFilterField = (fieldConfig) => {
  const { widget = 'string' } = fieldConfig;

  if (widget === 'list') {
    return !getListFieldInfo(/** @type {ListField} */ (fieldConfig)).hasSubFields;
  }

  return VALUE_FILTER_FIELD_TYPES.includes(widget);
};
