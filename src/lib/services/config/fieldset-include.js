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
 * Check whether a value can be used as the `max_depth` option of an include.
 * @param {any} value Value.
 * @returns {value is number} Result.
 */
export const isValidFieldsetDepth = (value) =>
  Number.isInteger(value) && value >= MIN_FIELDSET_DEPTH && value <= MAX_FIELDSET_DEPTH;

/**
 * Look for the loop an include of a fieldset closes, if it has been included already.
 * @template {{ name: string, maxDepth: any }} E
 * @param {E[]} entered Fieldsets being included, from the outermost one.
 * @param {string} name Name of the fieldset to include.
 * @param {any} maxDepth The `max_depth` option of the include.
 * @returns {{ previous: E[], loopDepths: any[] }} The previous includes of the same fieldset, and
 * the `max_depth` options of the includes making up the loop since the last one, any of which ends
 * it. Both are empty if there’s no loop.
 */
export const getFieldsetLoop = (entered, name, maxDepth) => {
  const previous = entered.filter((entry) => entry.name === name);
  const latest = previous.at(-1);

  return {
    previous,
    loopDepths: latest
      ? [...entered.slice(entered.lastIndexOf(latest) + 1).map((entry) => entry.maxDepth), maxDepth]
      : [],
  };
};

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
