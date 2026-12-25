/**
 * @import { Field } from '$lib/types/public';
 */

/**
 * Create a function to check whether any of the given fields, or any field nested in them, meets a
 * condition, so the callers can skip the work for the sites that don’t use an option. The results
 * are cached by field list, as the configuration is stable once loaded.
 * @param {(fieldConfig: Field | undefined) => boolean} test Function to check a single field.
 * @returns {(fields: Field[] | undefined) => boolean} Function.
 */
export const createFieldTreeCheck = (test) => {
  /** @type {WeakMap<Field[], boolean>} */
  const cache = new WeakMap();

  /**
   * Check a list of fields.
   * @param {Field[] | undefined} fields Fields.
   * @returns {boolean} Result.
   */
  const check = (fields) => {
    if (!fields) {
      return false;
    }

    const cached = cache.get(fields);

    if (cached !== undefined) {
      return cached;
    }

    const result = fields.some((fieldConfig) => {
      // The configuration check runs before anything has ruled out an empty list entry
      const { field, fields: subFields, types } = /** @type {any} */ (fieldConfig ?? {});

      return (
        test(fieldConfig) ||
        check(field ? [field] : undefined) ||
        check(subFields) ||
        !!types?.some((/** @type {any} */ type) => check(type?.fields))
      );
    });

    cache.set(fields, result);

    return result;
  };

  return check;
};
