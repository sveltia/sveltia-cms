import { isObject } from '@sveltia/utils/object';

import { mapSubValues, someSubField } from '$lib/services/contents/fields/list/subfields';

/**
 * @import { Field } from '$lib/types/public';
 */

/**
 * Create a function converting the values of certain fields in unflattened entry content, at any
 * depth, e.g. those stored in a file in another shape than the one the editor works with. The
 * content isn’t modified; an object or array is copied only if something in it changes.
 * @param {object} options Options.
 * @param {(field: Field) => boolean} options.matches Function checking whether a field is one whose
 * value is converted. It has to depend on nothing but the configuration, as the result is cached,
 * so content without any such field is skipped entirely.
 * @param {(value: any, field: Field) => any} [options.before] Function converting the value of a
 * matching field before those of its subfields. A value converted to `undefined` is removed.
 * @param {(value: any, field: Field) => any} [options.after] Function converting it after them.
 * @returns {<T extends Record<string, any>>(content: T, fields: Field[]) => T} Function taking the
 * content and the fields it’s made of.
 */
export const createContentConverter = ({ matches, before, after }) => {
  /** @type {WeakMap<Field, boolean>} */
  const cache = new WeakMap();

  /**
   * Convert the value of a field.
   * @param {any} value Field value.
   * @param {Field} field Field configuration.
   * @returns {any} Converted value. It’s the same value if nothing has changed.
   */
  const convertValue = (value, field) => {
    if (!someSubField(field, matches, cache)) {
      return value;
    }

    const matched = matches(field);
    const source = matched && before ? before(value, field) : value;

    const converted = mapSubValues(
      source,
      field,
      // eslint-disable-next-line no-use-before-define
      (obj, fields) => convertContent(obj, fields),
      convertValue,
    );

    let result = converted;

    if (Array.isArray(converted)) {
      // Keep the same array if none of the items has changed
      result = converted.every((item, index) => item === source[index])
        ? source
        : converted.filter((item) => item !== undefined);
    }

    return matched && after ? after(result, field) : result;
  };

  /**
   * Convert the content of an entry or an object.
   * @param {any} content Content. Anything but an object is returned as is.
   * @param {Field[]} fields Fields the content is made of.
   * @returns {any} Converted content. It’s the same object if nothing has changed.
   */
  const convertContent = (content, fields) => {
    if (!isObject(content)) {
      return content;
    }

    /** @type {Record<string, any>} */
    let result = content;

    fields.forEach((field) => {
      const { name } = field;

      if (!Object.hasOwn(content, name)) {
        return;
      }

      const value = convertValue(content[name], field);

      if (value === content[name]) {
        return;
      }

      if (result === content) {
        result = { ...content };
      }

      if (value === undefined) {
        delete result[name];
      } else {
        result[name] = value;
      }
    });

    return result;
  };

  return convertContent;
};
