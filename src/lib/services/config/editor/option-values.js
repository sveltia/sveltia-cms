import { isObject } from '@sveltia/utils/object';

/**
 * @import { SchemaFormInput, SchemaFormOption } from '$lib/services/config/editor/schema-input';
 */

/**
 * Get the values a list offers for an option whose input is a list to choose from: those given by
 * the schema, or `true` and `false` for a boolean, whose default the editor can’t tell, so leaving
 * it out has to be a choice of its own.
 * @param {SchemaFormInput} input Input of the option.
 * @returns {string[]} Values.
 */
export const getSelectValues = ({ kind, values }) =>
  kind === 'boolean' ? ['true', 'false'] : (values ?? []);

/**
 * Get the value of an option as the list to choose from shows it.
 * @param {unknown} value Value of the option.
 * @returns {string} Value in the list, or an empty string for an option left out, or with a value
 * the list doesn’t offer.
 */
export const toSelectValue = (value) =>
  typeof value === 'string' || typeof value === 'boolean' ? String(value) : '';

/**
 * Get the value of an option from the value chosen in its list.
 * @param {SchemaFormOption['kind']} kind Kind of the option.
 * @param {string} value Value chosen in the list.
 * @returns {string | boolean | undefined} Value of the option, or `undefined` to leave it out.
 */
export const fromSelectValue = (kind, value) => {
  if (value === '') {
    return undefined;
  }

  return kind === 'boolean' ? value === 'true' : value;
};

/**
 * Get the value of an option whose input is a list of strings, as the input shows it.
 * @param {unknown} value Value of the option.
 * @returns {string | undefined} Strings, one per line, or `undefined` if the value is neither left
 * out nor a list of strings, e.g. a list of objects, which the input can’t show.
 */
export const toLinesValue = (value) => {
  if (value === undefined) {
    return '';
  }

  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? value.join('\n')
    : undefined;
};

/**
 * Get the value of an option whose input is a list of strings, from the text entered.
 * @param {string} text Text, one string per line.
 * @returns {string[] | undefined} Strings, without blank lines or surrounding spaces, or
 * `undefined` to leave the option out if there are none.
 */
export const fromLinesValue = (text) => {
  const values = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return values.length ? values : undefined;
};

/**
 * Value a list offering an object shows for it.
 */
export const CHOICE_OBJECT_VALUE = '{}';

/**
 * Value a list offering any text shows for it, which is entered in a text input next to it.
 */
export const CHOICE_TEXT_VALUE = '""';

/**
 * Value a list offering a list of strings shows for it, which is entered in a multi-line input next
 * to it.
 */
export const CHOICE_LIST_VALUE = '[]';

/**
 * Get the value of an option whose input is a list that also offers an object or any text, as the
 * list shows it.
 * @param {unknown} value Value of the option.
 * @param {Pick<SchemaFormInput, 'values' | 'text' | 'list'>} input Input of the option.
 * @returns {string} Value in the list: {@link CHOICE_OBJECT_VALUE} for an object,
 * {@link CHOICE_TEXT_VALUE} for text the list doesn’t offer when any text can be entered,
 * {@link CHOICE_LIST_VALUE} for a list of strings when one can be entered, or an empty string for
 * an option left out, or with a value the list doesn’t offer.
 */
export const toChoiceValue = (value, { values = [], text = false, list = false }) => {
  if (isObject(value)) {
    return CHOICE_OBJECT_VALUE;
  }

  if (list && Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return CHOICE_LIST_VALUE;
  }

  if (text && typeof value === 'string' && value !== '' && !values.includes(value)) {
    return CHOICE_TEXT_VALUE;
  }

  return toSelectValue(value);
};

/**
 * Get the value of an option from the value chosen in a list that also offers an object.
 * @param {string} value Value chosen in the list.
 * @returns {string | boolean | Record<string, any> | undefined} Value of the option: a boolean for
 * `true` and `false`, an empty object, or `undefined` to leave it out.
 */
export const fromChoiceValue = (value) => {
  if (value === CHOICE_OBJECT_VALUE) {
    return {};
  }

  return value === 'true' || value === 'false'
    ? value === 'true'
    : fromSelectValue('string', value);
};
