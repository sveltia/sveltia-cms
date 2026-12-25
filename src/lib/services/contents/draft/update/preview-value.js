/**
 * Conversion of a value given by a custom preview to one the entry draft can hold.
 */

/**
 * Keys a value can’t have, as they end up in flattened key paths that are unflattened on save.
 */
const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];

/**
 * Convert a value given by a preview to plain JavaScript, detached from the caller’s objects. A
 * preview template reads the values from Immutable Maps, so it may hand back Immutable collections,
 * which can also be nested in plain objects and arrays.
 * @param {any} value Value.
 * @param {Set<object>} [ancestors] Objects the value is in, to find a circular reference.
 * @returns {any} Plain value.
 * @throws {Error} If the value has something that can’t be stored.
 */
export const toPlainValue = (value, ancestors = new Set()) => {
  if (['function', 'symbol', 'bigint'].includes(typeof value)) {
    throw new Error(`a ${typeof value} can’t be stored`);
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (ancestors.has(value)) {
    throw new Error('the value is circular');
  }

  /**
   * Convert a value held by this one.
   * @param {any} child Value.
   * @returns {any} Plain value.
   */
  const convert = (child) => toPlainValue(child, new Set([...ancestors, value]));

  // Immutable collections are read here rather than with `toJS()`, which silently drops keys like
  // `constructor`. The markers work for any copy of Immutable, which may not be loaded here
  if (value['@@__IMMUTABLE_RECORD__@@']) {
    return convert(value.toObject());
  }

  if (value['@@__IMMUTABLE_ITERABLE__@@']) {
    return convert(
      value['@@__IMMUTABLE_KEYED__@@'] ? Object.fromEntries(value.entries()) : value.toArray(),
    );
  }

  if (typeof value.toJS === 'function') {
    return convert(value.toJS());
  }

  if (Array.isArray(value)) {
    return value.map(convert);
  }

  // Objects from another realm, such as the preview frame’s, have other prototypes, so `instanceof`
  // can’t be used
  const tag = Object.prototype.toString.call(value).slice(8, -1);
  const prototype = Object.getPrototypeOf(value);

  if (tag !== 'Object' || (prototype !== null && Object.getPrototypeOf(prototype) !== null)) {
    const name = tag === 'Object' ? value.constructor?.name : tag;

    throw new Error(`a \`${name}\` object can’t be stored`);
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => {
      if (UNSAFE_KEYS.includes(key)) {
        throw new Error(`the key \`${key}\` isn’t allowed in a value`);
      }

      return [key, convert(child)];
    }),
  );
};
