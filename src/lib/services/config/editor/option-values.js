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
 * Check whether a value is a list of strings that can be entered one per line. A blank string, such
 * as the “none” choice of a Select field, or one with surrounding spaces or a line break would be
 * lost or changed by {@link fromLinesValue} as soon as the list is edited.
 * @param {unknown} value Value of the option.
 * @returns {value is string[]} Result.
 */
const isLineList = (value) =>
  Array.isArray(value) &&
  value.every(
    (item) => typeof item === 'string' && !!item && item === item.trim() && !/[\r\n]/.test(item),
  );

/**
 * Get the value of an option whose input is a list of strings, as the input shows it.
 * @param {unknown} value Value of the option.
 * @returns {string | undefined} Strings, one per line, or `undefined` if the value is neither left
 * out nor a list the input can show, e.g. a list of objects, or one with a blank string.
 */
export const toLinesValue = (value) => {
  if (value === undefined) {
    return '';
  }

  return isLineList(value) ? value.join('\n') : undefined;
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
 * Check whether a value is a pair of numbers, like the `center` of a Map field.
 * @param {unknown} value Value of the option.
 * @returns {value is [number, number]} Result.
 */
export const isNumberPair = (value) =>
  Array.isArray(value) && value.length === 2 && value.every((item) => Number.isFinite(item));

/**
 * Check whether a value of an option whose type the user chooses can be shown in its input without
 * changing it: a boolean, a finite number, or text on a single line, which isn’t empty, as an
 * empty one stands for the option left out.
 * @param {unknown} value Value of the option.
 * @returns {value is string | number | boolean} Result.
 */
export const canShowScalar = (value) => {
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }

  if (typeof value === 'string') {
    return value !== '' && !/[\r\n]/.test(value);
  }

  return typeof value === 'boolean';
};

/**
 * Check whether the input of a list of values can show the value of its option. An empty string is
 * a value of its own in a list.
 * @param {unknown} value Value of the option.
 * @param {boolean} [single] Whether a single value can be given instead of a list.
 * @returns {boolean} Result.
 */
export const canShowValues = (value, single = false) => {
  if (value === undefined) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.every((item) => item === '' || canShowScalar(item));
  }

  return single && canShowScalar(value);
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
 * Value a list offering a number shows for it, which is entered in a number input next to it.
 */
export const CHOICE_NUMBER_VALUE = '#';

/**
 * Value a list offering a pair of numbers shows for it, which is entered in two number inputs next
 * to it.
 */
export const CHOICE_PAIR_VALUE = '[#,#]';

/**
 * Values a list shows for a value entered in an input next to it.
 */
export const ENTERED_CHOICE_VALUES = [
  CHOICE_TEXT_VALUE,
  CHOICE_LIST_VALUE,
  CHOICE_NUMBER_VALUE,
  CHOICE_PAIR_VALUE,
];

/**
 * Values a list shows for something other than the value itself, including an option left out,
 * which can’t be offered as values of their own.
 */
export const RESERVED_CHOICE_VALUES = ['', CHOICE_OBJECT_VALUE, ...ENTERED_CHOICE_VALUES];

/**
 * Get the value of an option whose input is a list that also offers an object or any text, as the
 * list shows it.
 * @param {unknown} value Value of the option.
 * @param {Pick<SchemaFormInput, 'values' | 'text' | 'list' | 'number' | 'pair'> &
 * { strings?: boolean, keepBlank?: boolean }} input Input of the option. With `strings`, the values
 * are all strings, so `true` and `false` don’t stand for booleans. With `keepBlank`, an empty
 * string is text rather than the option left out, like a value in a list.
 * @returns {string} Value in the list: {@link CHOICE_OBJECT_VALUE} for an object,
 * {@link CHOICE_TEXT_VALUE} for text the list doesn’t offer when any text can be entered,
 * {@link CHOICE_LIST_VALUE} for a list of strings when one can be entered,
 * {@link CHOICE_NUMBER_VALUE} or {@link CHOICE_PAIR_VALUE} for a number or a pair of numbers when
 * one can be entered, or an empty string for an option left out, or with a value the list doesn’t
 * offer.
 */
export const toChoiceValue = (
  value,
  {
    values = [],
    text = false,
    list = false,
    number = false,
    pair = false,
    strings = false,
    keepBlank = false,
  },
) => {
  if (isObject(value)) {
    return CHOICE_OBJECT_VALUE;
  }

  if (list && isLineList(value)) {
    return CHOICE_LIST_VALUE;
  }

  if (number && Number.isFinite(value)) {
    return CHOICE_NUMBER_VALUE;
  }

  if (pair && isNumberPair(value)) {
    return CHOICE_PAIR_VALUE;
  }

  if (keepBlank && text && value === '') {
    return CHOICE_TEXT_VALUE;
  }

  // The strings `true` and `false` are text, as choosing them in the list would save a boolean,
  // unless the list only offers strings
  if (
    text &&
    typeof value === 'string' &&
    value !== '' &&
    (!values.includes(value) || (!strings && (value === 'true' || value === 'false')))
  ) {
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

/**
 * Check whether a list that also offers other values can show the value of its option without
 * changing it. An option with a value it can’t show is left out of the form.
 * @param {unknown} value Value of the option.
 * @param {Pick<SchemaFormInput, 'values' | 'text' | 'list' | 'number' | 'pair' | 'definition'>}
 * input Input of the option.
 * @returns {boolean} Result. An object is shown if the input has a definition for one.
 */
export const canShowChoice = (value, input) => {
  // An empty string or a blank value in the file is the same as leaving the option out
  if (value === undefined || value === null || value === '') {
    return true;
  }

  if (isObject(value)) {
    return !!input.definition;
  }

  const selected = toChoiceValue(value, input);

  // A string is only entered as text, even when spelled like what the list shows for another kind
  // of value, like `#`
  if (
    (typeof value !== 'string' || selected === CHOICE_TEXT_VALUE) &&
    ENTERED_CHOICE_VALUES.includes(selected)
  ) {
    return true;
  }

  return !!input.values?.includes(selected) && fromChoiceValue(selected) === value;
};

/**
 * Check whether an option is superseded by another one the object has, so its input is left out: a
 * Relation field with the `collections` option has no `collection` or `file` of its own. One that
 * is set anyway, which is reported as an error, is still shown so it can be removed.
 * @param {string} definitionName Name of the definition in the JSON schema describing the object.
 * @param {string} key Option name.
 * @param {Record<string, any>} values Object being edited.
 * @returns {boolean} Result.
 */
export const isSupersededOption = (definitionName, key, values) =>
  definitionName === 'RelationField' &&
  (key === 'collection' || key === 'file') &&
  values.collections !== undefined &&
  values[key] === undefined;
