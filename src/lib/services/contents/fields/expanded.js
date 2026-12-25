/**
 * Values of the fields with the `fields` option, which hold an object instead of a single value.
 */

import { convertDateTimeValues } from '$lib/services/contents/fields/date-time/convert';
import { convertImageValues } from '$lib/services/contents/fields/image/convert';

/**
 * @import { Field } from '$lib/types/public';
 */

/**
 * Convert the images and dates saved on their own, before the `fields` option was added to the
 * Image or DateTime field, to the object the field holds with the option, at any depth.
 * @template {Record<string, any>} T
 * @param {T} values Unflattened entry content, or the values of a rich text editor component.
 * @param {Field[]} fields Fields.
 * @returns {T} Converted values. It’s the same object if nothing has changed.
 */
export const convertExpandedValues = (values, fields) =>
  /** @type {T} */ (convertDateTimeValues(convertImageValues(values, fields), fields));
