import { isPlainObject, mapValuesDeep, unflattenMap } from '$lib/services/utils/object';

/**
 * @import { FlattenedEntryContent } from '$lib/types/private';
 */

/**
 * Copy the arrays and plain objects in the given value. Unflattening can keep an array of the
 * original content, which custom templates must not be able to change.
 * @param {any} value Value.
 * @returns {any} Copy. Any other value, like a `Date`, is returned as is.
 */
export const copyContent = (value) => mapValuesDeep(value, () => undefined, isPlainObject);

/**
 * Unflatten entry content into a plain nested object that can be handed to custom templates.
 * @param {FlattenedEntryContent} content Flattened content.
 * @returns {Record<string, any>} Nested object, sharing no array or plain object with the content.
 */
export const toPlainContent = (content) => copyContent(unflattenMap(content));
