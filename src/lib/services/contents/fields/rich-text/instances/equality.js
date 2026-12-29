/**
 * Compare the values read from a component instance with the values it’s expected to have once some
 * of them have been replaced or cleared.
 */

import equal from 'fast-deep-equal';

import { isPlainObject } from '$lib/services/utils/object';

/**
 * @typedef {object} ChangedKeyPaths
 * @property {Set<string>} replaced Key paths of values replaced with others, which are compared as
 * strings, as a value can be read as a string from the new text while it was a number.
 * @property {Set<string>} cleared Key paths of values and lists cleared, where any way to write an
 * empty value is the same.
 */

/**
 * Check if a value is empty, the way a cleared Relation field can be.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isEmptyValue = (value) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

/**
 * Check if the values read are the expected ones. A property missing on one side is the same as one
 * that’s `undefined` on the other.
 * @param {any} actual Values read.
 * @param {any} expected Expected values.
 * @param {ChangedKeyPaths} changes Key paths of the changed values.
 * @param {string} [keyPath] Key path of the values.
 * @returns {boolean} Result.
 */
export const isExpectedValue = (actual, expected, changes, keyPath = '') => {
  const { replaced, cleared } = changes;

  if (cleared.has(keyPath) && isEmptyValue(expected)) {
    return isEmptyValue(actual);
  }

  if (replaced.has(keyPath)) {
    return (
      ['string', 'number', 'boolean'].includes(typeof actual) && String(actual) === String(expected)
    );
  }

  /**
   * Get the key path of a property or item.
   * @param {string | number} key Key.
   * @returns {string} Key path.
   */
  const join = (key) => (keyPath ? `${keyPath}.${key}` : `${key}`);

  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, index) => isExpectedValue(actual[index], item, changes, join(index)))
    );
  }

  if (isPlainObject(expected)) {
    return (
      isPlainObject(actual) &&
      [...new Set([...Object.keys(actual), ...Object.keys(expected)])].every((key) =>
        isExpectedValue(
          /** @type {any} */ (actual)[key],
          /** @type {any} */ (expected)[key],
          changes,
          join(key),
        ),
      )
    );
  }

  return equal(actual, expected);
};
