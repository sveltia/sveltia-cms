import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { ComputeField, Field, LocaleCode, NumberField } from '$lib/types/public';
 */

/**
 * Cache of {@link Intl.NumberFormat} instances for {@link getNumberFormatter}, keyed by canonical
 * locale.
 * @type {Map<LocaleCode | undefined, Intl.NumberFormat>}
 */
const numberFormatterCache = new Map();

/**
 * Get a formatter to display a Number field value. It keeps every fraction digit the value has:
 * the default of {@link Intl.NumberFormat} rounds the value to 3 digits, showing `35.681236` as
 * `35.681` and `0.0004` as `0`.
 * @param {LocaleCode | undefined} canonicalLocale Canonical locale code.
 * @returns {Intl.NumberFormat} Formatter.
 */
export const getNumberFormatter = (canonicalLocale) =>
  getOrCreate(numberFormatterCache, canonicalLocale, () =>
    Intl.NumberFormat(canonicalLocale, { maximumFractionDigits: 20 }),
  );

/**
 * Get the `value_type` option of a Number or Compute field, with its default: `int` for a Number
 * field, and `string` for a Compute field.
 * @param {NumberField | ComputeField} fieldConfig Field configuration.
 * @returns {string} Value type.
 */
export const getValueType = ({ widget, value_type: valueType }) =>
  valueType ?? (widget === 'compute' ? 'string' : 'int');

/**
 * Whether the field stores its value as a floating-point number rather than an integer. A Compute
 * field with a numeric `value_type` means the same as a Number field’s.
 * @param {NumberField | ComputeField} fieldConfig Field configuration.
 * @returns {boolean} `true` if the `value_type` is `float` or `float/string`.
 */
export const isFloatType = (fieldConfig) =>
  ['float', 'float/string'].includes(getValueType(fieldConfig));

/**
 * Whether the field stores its value as a string rather than a number. That’s the case for the
 * `int/string` and `float/string` types, as well as any custom `value_type`, which includes the
 * `string` type of a Compute field.
 * @param {NumberField | ComputeField} fieldConfig Field configuration.
 * @returns {boolean} `true` if the stored value is a string.
 */
export const isStringOutput = (fieldConfig) =>
  !['int', 'float'].includes(getValueType(fieldConfig));

/**
 * Whether the given field yields a number: a Number field, or a Compute field whose `value_type` is
 * anything but `string`, which makes its `value` an arithmetic expression. The number may still be
 * stored as a string; see {@link storesNumber}.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const yieldsNumber = (fieldConfig) =>
  fieldConfig.widget === 'number' ||
  (fieldConfig.widget === 'compute' &&
    getValueType(/** @type {ComputeField} */ (fieldConfig)) !== 'string');

/**
 * Whether the given field stores its value as a number: a Number field or a Compute field with the
 * `int` or `float` value type.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const storesNumber = (fieldConfig) =>
  (fieldConfig.widget === 'number' || fieldConfig.widget === 'compute') &&
  !isStringOutput(/** @type {NumberField | ComputeField} */ (fieldConfig));

/**
 * Parse the given value as a number, the way a number input does: a number is taken as is, and a
 * string is parsed as a whole, not just its leading digits like `parseInt()` does, which reads
 * `12abc` as `12` and `1e3` as `1`.
 * @param {unknown} value Value.
 * @returns {number} Number, or `NaN` if the value is a blank string or isn’t a number or a string.
 */
export const parseNumber = (value) =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim()
      ? Number(value)
      : Number.NaN;

/**
 * Cast the given number according to the field’s `value_type`: an integer type drops the fraction.
 * @param {number} number Number, which can be `NaN`.
 * @param {NumberField} fieldConfig Field configuration.
 * @returns {number} Number to be stored, or `NaN` if the field can’t store it: it isn’t a finite
 * number, or it’s an integer beyond the range JavaScript can represent exactly.
 */
const castNumber = (number, fieldConfig) => {
  // Adding zero turns `-0` into `0`, which is what `-0` or `-0.4` in an integer field means
  if (isFloatType(fieldConfig)) {
    return Number.isFinite(number) ? number + 0 : NaN;
  }

  const integer = Math.trunc(number);

  return Number.isSafeInteger(integer) ? integer + 0 : NaN;
};

/**
 * Whether the given stored value of a Number field is something other than a number the field can
 * store, like the text of an input that couldn’t be parsed, which the editor stores so it can be
 * reported as invalid rather than lost.
 * @param {any} value Value in the entry draft.
 * @param {NumberField} fieldConfig Field configuration.
 * @returns {boolean} `true` if the value is invalid. An empty value is not.
 */
export const isInvalidNumberValue = (value, fieldConfig) => {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
    return false;
  }

  return Number.isNaN(castNumber(Number(value), fieldConfig));
};

/**
 * Get the value to be stored in the entry draft for the given number input value, cast according
 * to the field’s `value_type`.
 * @param {object} args Arguments.
 * @param {number | string | undefined} args.inputValue Value of the number input. `undefined` if
 * the input is empty, or a string holding the text in the input if it can’t be parsed as a number.
 * @param {NumberField} args.fieldConfig Field configuration.
 * @returns {string | number | null} Value to be stored. An empty input is stored as `null` for the
 * number types, or an empty string for the string types. Text that isn’t a number, a non-finite
 * number like `Infinity` and an integer beyond the safe range are stored as a string, which the
 * validation reports as invalid, instead of being silently dropped or changed: `Infinity` would be
 * written as `.inf` in YAML or `null` in JSON, and `1e21` would be read as `1` by `parseInt()`.
 */
export const getNumberFieldValue = ({ inputValue, fieldConfig }) => {
  if (typeof inputValue === 'string') {
    return inputValue;
  }

  if (inputValue === undefined || Number.isNaN(inputValue)) {
    return isStringOutput(fieldConfig) ? '' : null;
  }

  const value = castNumber(inputValue, fieldConfig);

  if (Number.isNaN(value)) {
    return String(inputValue);
  }

  return isStringOutput(fieldConfig) ? String(value) : value;
};

/**
 * Get the value to be shown in the editor’s number input for the given stored value.
 * @param {object} args Arguments.
 * @param {string | number | null | undefined} args.currentValue Value in the entry draft.
 * @param {NumberField} args.fieldConfig Field configuration.
 * @param {number | string | undefined} [args.inputValue] Current input value. If the stored value
 * is the invalid value it converts to, the input is kept as is, so the text the user is typing
 * isn’t replaced.
 * @returns {number | string | undefined} Number to be shown. `undefined` if there is no stored
 * value, or it is blank or can’t be parsed, which empties the input.
 */
export const getNumberInputValue = ({ currentValue, fieldConfig, inputValue = undefined }) => {
  if (
    isInvalidNumberValue(currentValue, fieldConfig) &&
    currentValue === getNumberFieldValue({ inputValue, fieldConfig })
  ) {
    return inputValue;
  }

  if (typeof currentValue === 'number') {
    return currentValue;
  }

  if (typeof currentValue !== 'string' || !currentValue.trim()) {
    return undefined;
  }

  // Parse the whole string, not just its leading digits like `parseInt()` does, which reads `1e21`
  // as `1`
  const value = castNumber(Number(currentValue), fieldConfig);

  return Number.isNaN(value) ? undefined : value;
};

/**
 * The most steps a slider is shown for. `Slider` builds a list of every step, so a range like 0 to
 * a billion would freeze the page, and a single step couldn’t be picked with a pointer anyway.
 */
const MAX_SLIDER_STEPS = 1000;

/**
 * Get the range of the slider shown with a Number field’s input. There is none unless both
 * `min` and `max` are set, nor if the field is numbered automatically, stepping is turned off with
 * a `step` of `-1`, the range has fewer than two steps, such as 0 to 1 by 1, or too many steps, or
 * an integer field has a fraction in its range or step.
 * @param {NumberField} fieldConfig Field configuration.
 * @returns {{ min: number, max: number, step: number } | undefined} Range, or `undefined` if no
 * slider is shown.
 */
export const getSliderRange = (fieldConfig) => {
  const { min, max, step = 1, auto_increment: autoIncrement } = fieldConfig;

  if (typeof min !== 'number' || typeof max !== 'number' || step === -1 || autoIncrement) {
    return undefined;
  }

  // A step of zero or less is taken as 1, as the input does
  const stepSize = Number.isFinite(step) && step > 0 ? step : 1;

  if (!isFloatType(fieldConfig) && ![min, max, stepSize].every(Number.isInteger)) {
    return undefined;
  }

  // Tolerate floating point errors, e.g. `0.3 / 0.1` is `2.9999999999999996`
  const stepCount = Math.floor((max - min) / stepSize + 1e-9);

  // `NaN` or an infinite range fails this too
  if (!(stepCount >= 2 && stepCount <= MAX_SLIDER_STEPS)) {
    return undefined;
  }

  return { min, max, step: stepSize };
};
