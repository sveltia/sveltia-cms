/**
 * Helpers for the fields with the `fields` option, such as DateTime and Image fields, which are
 * expanded into Object or List fields.
 */

import { isObject } from '@sveltia/utils/object';

import { getSubFields } from '$lib/services/config/parser/utils/fields';

/**
 * @import { Field } from '$lib/types/public';
 */

/**
 * Find the field a key path refers to, stepping through the items of List fields.
 * @param {Field[]} fields Fields the key path refers to.
 * @param {string} keyPath Key path, which can be prefixed with `fields.`.
 * @returns {any} Field, or `undefined` if there’s no such field.
 */
export const findFieldByKeyPath = (fields, keyPath) => {
  /** @type {any} */
  let field;

  const found = keyPath
    .replace(/^fields\./, '')
    .split('.')
    .every((segment) => {
      // An item of a List field, whose subfields are looked up next
      if (field?.widget === 'list' && /^(?:\*|\d+)$/.test(segment)) {
        return true;
      }

      field = (field ? getSubFields(field) : fields).find(({ name }) => name === segment);

      return !!field;
    });

  return found ? field : undefined;
};

/**
 * Get the properties selected with the `fields` option, leaving out any invalid or repeated one,
 * which the parser reports. Nothing works without the required property, so it’s added if it’s
 * missing.
 * @template {{ property: string, options: object }} S
 * @param {unknown[]} items Option value. Each item is a property name, or an object with the
 * options of the subfield.
 * @param {object} args Arguments.
 * @param {(item: unknown) => S['property'] | undefined} args.getProperty Function to get the
 * property an item refers to.
 * @param {S['property']} args.required Required property.
 * @returns {S[]} Properties, each with at least the name of the subfield in its options.
 */
export const selectProperties = (items, { getProperty, required }) => {
  /** @type {Map<S['property'], S>} */
  const selected = new Map();

  items.forEach((item) => {
    const property = getProperty(item);

    if (property && !selected.has(property)) {
      const { property: _property, ...options } = /** @type {Record<string, unknown>} */ (
        isObject(item) ? item : { name: item }
      );

      selected.set(property, /** @type {S} */ ({ property, options }));
    }
  });

  return [
    ...(selected.has(required)
      ? []
      : [/** @type {S} */ ({ property: required, options: { name: required } })]),
    ...selected.values(),
  ];
};
