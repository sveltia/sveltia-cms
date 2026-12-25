import { isObject } from '@sveltia/utils/object';

import { hasCircularReference } from '$lib/services/contents/file/process';

/**
 * Copy a value, converting each `Date` object, which YAML and TOML parsers can return, to an ISO
 * 8601 string.
 * @param {unknown} value Value.
 * @returns {any} Copy. An invalid date becomes the `Invalid Date` string.
 */
const copyValue = (value) => {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    const date = /** @type {Date} */ (value);

    return Number.isNaN(date.getTime()) ? String(date) : date.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map(copyValue);
  }

  if (isObject(value)) {
    // A property without a value is the same as an absent one, as in a file
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, item]) =>
        item === undefined ? [] : [[key, copyValue(item)]],
      ),
    );
  }

  return value;
};

/**
 * Copy the content given to `CMS.validateContent()`, so it’s never modified.
 * @param {Record<string, any> | any[]} data Content.
 * @returns {any} Copy, with dates as strings.
 * @throws {TypeError} If the content refers back to itself.
 */
export const copyContent = (data) => {
  if (hasCircularReference(data)) {
    throw new TypeError('The `data` option for `CMS.validateContent()` must not be circular');
  }

  return copyValue(data);
};
