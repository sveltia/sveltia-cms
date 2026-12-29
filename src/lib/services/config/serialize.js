/**
 * Serialize a value so that no two values a configuration may be validated differently for read the
 * same, unlike `JSON.stringify()`, which drops or changes `undefined`, `NaN`, `Infinity`, regular
 * expressions, dates and big integers, all of which a configuration given to `CMS.init()` can hold.
 * @param {unknown} value Value.
 * @param {Set<object>} [ancestors] Objects holding the value, to find a circular reference.
 * @returns {string} Text.
 * @throws {Error} If the value holds something that can’t be told apart, e.g. a function, a `Map`
 * or a circular reference.
 */
export const serialize = (value, ancestors = new Set()) => {
  if (value === null || value === undefined) {
    return String(value);
  }

  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'number':
    case 'boolean':
      return String(value);
    case 'bigint':
      return `${value}n`;
    case 'object':
      break;
    default:
      throw new Error(`Unserializable ${typeof value}`);
  }

  if (value instanceof RegExp) {
    return `r${JSON.stringify([value.source, value.flags])}`;
  }

  if (value instanceof Date) {
    return `d${value.getTime()}`;
  }

  const isArray = Array.isArray(value);

  if (!isArray && Object.prototype.toString.call(value) !== '[object Object]') {
    throw new Error('Unserializable object');
  }

  if (ancestors.has(value)) {
    throw new Error('Circular reference');
  }

  ancestors.add(value);

  // A hole in an array is skipped by the validator, unlike `undefined`
  const items = isArray
    ? Array.from(value, (item, index) => (index in value ? serialize(item, ancestors) : ''))
    : Object.entries(value).map(
        ([key, item]) => `${JSON.stringify(key)}:${serialize(item, ancestors)}`,
      );

  ancestors.delete(value);

  return isArray ? `[${items.length}:${items.join()}]` : `{${items.join()}}`;
};
