/**
 * Tell whether anything a set of values holds is gone from another.
 */

import { flattenKeys } from '$lib/services/utils/object';

/**
 * Check whether a value holds nothing, so leaving it out of a file loses nothing.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
export const isBlank = (value) =>
  value === undefined ||
  value === null ||
  value === '' ||
  // A TOML date is an object without properties
  (typeof value === 'object' && !(value instanceof Date) && Object.values(value).every(isBlank));

/**
 * Check whether anything an object holds, at any depth, is gone from the new one, like a property
 * of a nested object or an item of a list. Values that have only changed aren’t reported.
 * @param {Record<string, any>} original Old object.
 * @param {Record<string, any>} updated New object.
 * @returns {boolean} Result.
 */
export const losesValues = (original, updated) => {
  const updatedMap = flattenKeys(updated);

  return Object.entries(flattenKeys(original)).some(
    ([keyPath, value]) => !isBlank(value) && isBlank(updatedMap[keyPath]),
  );
};
