import { isObject } from '@sveltia/utils/object';

/**
 * @import { FieldsetInclude } from '$lib/types/public';
 */

/**
 * Range of the `max_depth` option of an include.
 */
export const MIN_FIELDSET_DEPTH = 2;
export const MAX_FIELDSET_DEPTH = 10;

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
