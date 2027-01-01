/*
 * How a value is written in a diff. It’s apart from the rest of the diff, which is in a chunk of
 * its own, to tell which changes a diff doesn’t show.
 */

/**
 * Convert a value to the text shown in a diff.
 * @param {any} value Value.
 * @returns {string} Text. An empty list or object placeholder, as well as `null`, gives an empty
 * string.
 */
export const toDiffText = (value) => {
  if (value === undefined || value === null) {
    return '';
  }

  if (typeof value === 'string') {
    return value;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }

  if (typeof value === 'object') {
    return Object.keys(value).length ? JSON.stringify(value) : '';
  }

  return String(value);
};

/**
 * Convert a value to text that also tells its type, unlike {@link toDiffText}: an empty string from
 * `null`, an empty list or object, or `false` from the string `'false'`.
 * @param {any} value Value.
 * @returns {string} Text, in the JSON notation. Empty only if there’s no value at all.
 */
export const toLiteralText = (value) => {
  if (value === undefined) {
    return '';
  }

  // JSON has no notation for a date or a number like `NaN`. Leave them without quotes, so they’re
  // told from the same text
  if (typeof value === 'number' || value instanceof Date) {
    return toDiffText(value);
  }

  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    // A custom parser can give a value JSON doesn’t support, e.g. a `BigInt`
    return String(value);
  }
};
