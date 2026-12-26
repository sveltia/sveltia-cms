import { isObject } from '@sveltia/utils/object';

import { hasSchemaFormOptions } from '$lib/services/config/editor/form-options';
import { isItemList } from '$lib/services/config/editor/item-list';
import {
  canShowChoice,
  canShowScalar,
  canShowValues,
  isNumberPair,
  isSupersededOption,
  toLinesValue,
} from '$lib/services/config/editor/option-values';
import { isPropertyList } from '$lib/services/config/editor/properties';

/**
 * @import { SchemaFormOption } from '$lib/services/config/editor/schema-input';
 */

/**
 * Check if an object can get a form of its own inside other forms: not one of those forms, which
 * would nest without end, and with something to show.
 * @param {string | undefined} definition Name of the definition describing the object in the JSON
 * schema.
 * @param {string[]} chain Names of the definitions of the forms it would be in.
 * @returns {boolean} Result.
 */
export const canNestForm = (definition, chain) =>
  !!definition && !chain.includes(definition) && hasSchemaFormOptions(definition, chain);

/**
 * Check whether the input of an option can show its value without changing it. An option it can’t
 * show is left out of the form, so it’s kept as it is.
 * @param {SchemaFormOption} option Option.
 * @param {object} context Context.
 * @param {string} context.definitionName Name of the definition in the JSON schema describing the
 * object the option belongs to.
 * @param {Record<string, any>} context.values Object being edited.
 * @param {string[]} context.chain Names of the definitions of the form and those it’s in.
 * @returns {boolean} Result.
 */
export const canShowOption = (option, { definitionName, values, chain }) => {
  const { key, kind, definition, text, single, item } = option;

  if (isSupersededOption(definitionName, key, values)) {
    return false;
  }

  const rawValue = values[key];
  // A blank value in the file is the same as leaving the option out
  const value = rawValue ?? undefined;

  switch (kind) {
    // A list the input can’t show, e.g. of objects, is left out
    case 'strings':
      return toLinesValue(value) !== undefined;

    // Their type matters, so a blank value isn’t the same as leaving the option out
    case 'value':
      return rawValue === undefined || canShowScalar(rawValue);

    case 'values':
      return canShowValues(rawValue, single);

    case 'wrapped':
      return (
        (value === undefined || isItemList(value, !!item?.text) || isObject(value)) &&
        canNestForm(definition, chain) &&
        canNestForm(item?.definition, chain)
      );

    case 'properties':
      return isPropertyList(value);

    case 'items':
      return isItemList(value, !!text) && canNestForm(definition, chain);

    case 'pair':
      return value === undefined || isNumberPair(value);

    // The number input would remove a value that isn’t a number as it’s shown
    case 'number':
      return value === undefined || typeof value === 'number';

    // An object that isn’t one is left out, e.g. `true` for options that also take a boolean, or
    // whose form would have nothing to show
    case 'object':
      return (value === undefined || isObject(value)) && canNestForm(definition, chain);

    // A list offering other values leaves out one it can’t show, including an object whose form
    // would have nothing to show
    case 'choice':
      return (
        canShowChoice(rawValue, option) && (!isObject(rawValue) || canNestForm(definition, chain))
      );

    default:
      return true;
  }
};
