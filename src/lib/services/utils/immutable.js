/**
 * Conversion of Immutable.js values, given by custom code, to plain JavaScript. A site can bundle
 * its own copy of the library, which can be another major version, so nothing here relies on the
 * copy the CMS loads, which may not be loaded at all.
 */

import { isPlainObject, mapValuesDeep } from '$lib/services/utils/object';

/**
 * Check whether a value is an Immutable collection or record. The markers are the same in every
 * version. Any other object with a `toJS()` method is treated in the same way.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isImmutable = (value) =>
  value !== null &&
  typeof value === 'object' &&
  (!!value['@@__IMMUTABLE_ITERABLE__@@'] ||
    !!value['@@__IMMUTABLE_RECORD__@@'] ||
    typeof value.toJS === 'function');

/**
 * Convert an Immutable collection or record to a plain object or array, but not the values in it.
 * It’s read here rather than with its `toJS()` method, which silently drops keys like
 * `constructor`, and, before version 4, leaves the collections nested in a plain object alone.
 * @param {any} value Value.
 * @returns {any} Plain object or array, or `undefined` if the value is something else.
 */
export const unwrapImmutable = (value) => {
  if (!isImmutable(value)) {
    return undefined;
  }

  if (value['@@__IMMUTABLE_RECORD__@@']) {
    return value.toObject();
  }

  if (value['@@__IMMUTABLE_ITERABLE__@@']) {
    return value['@@__IMMUTABLE_KEYED__@@'] ? Object.fromEntries(value.entries()) : value.toArray();
  }

  return value.toJS();
};

/**
 * Check whether a value is, or has anywhere in it, something {@link unwrapImmutable} converts.
 * @param {any} value Value.
 * @param {Set<any>} [visited] Objects already looked into, so that a circular reference, which is
 * left for the caller to deal with, doesn’t make this go on forever.
 * @returns {boolean} Result.
 */
const hasImmutable = (value, visited = new Set()) => {
  if (isImmutable(value)) {
    return true;
  }

  if (!(Array.isArray(value) || isPlainObject(value)) || visited.has(value)) {
    return false;
  }

  visited.add(value);

  return Object.values(value).some((item) => hasImmutable(item, visited));
};

/**
 * Copy a value, converting the Immutable values in it, however deep, to plain objects and arrays.
 * @param {any} value Value.
 * @returns {any} Copy. Anything but a plain object or array, such as a `File`, is kept as is.
 */
export const copyAsPlain = (value) =>
  mapValuesDeep(
    value,
    (item) => {
      const unwrapped = unwrapImmutable(item);

      return unwrapped === undefined ? undefined : copyAsPlain(unwrapped);
    },
    isPlainObject,
  );

/**
 * Convert the Immutable values in a value, however deep, to plain objects and arrays. A value
 * without any is returned as is rather than copied, as this can be called on every keystroke.
 * @param {any} value Value.
 * @returns {any} Plain value.
 */
export const convertImmutable = (value) => (hasImmutable(value) ? copyAsPlain(value) : value);
