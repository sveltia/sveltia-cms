/**
 * @import { Field, StringField } from '$lib/types/public';
 */

/**
 * Check whether the given field holds plain text written by a user: a String field without a data
 * type such as URL, or a Text field.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const holdsPlainText = (fieldConfig) => {
  const { widget = 'string' } = fieldConfig;
  const { type = 'text' } = /** @type {StringField} */ (fieldConfig);

  return widget === 'text' || (widget === 'string' && type === 'text');
};
