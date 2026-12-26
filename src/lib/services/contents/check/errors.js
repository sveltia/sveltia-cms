import { getFlagMessage } from '$lib/services/contents/check/field';
import { isKeyPathWithin } from '$lib/services/contents/entry/key-paths';

/**
 * @import { ContentValidationError } from '$lib/types/public';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Create a collector of errors, which keeps one error per key path and type.
 * @returns {{
 * add: (keyPath: FieldKeyPath, type: string, message: string) => void,
 * addMissing: (keyPath: FieldKeyPath, fieldConfig: Field) => void,
 * addMismatch: (keyPath: FieldKeyPath, message?: string) => void,
 * getErrors: (fields: Field[]) => ContentValidationError[],
 * }} Collector. `add` records an error, `addMissing` one about a required value that’s missing, and
 * `addMismatch` one about a value of the wrong type. The latter two leave out the errors below the
 * key path, which would only repeat that an object or list isn’t there. `getErrors` returns the
 * errors in the order of the top-level fields, followed by those about the whole entry.
 */
export const createErrorCollector = () => {
  /** @type {Map<string, ContentValidationError>} */
  const errors = new Map();
  /** @type {Set<FieldKeyPath>} */
  const containers = new Set();

  /**
   * Record an error, unless there’s one of the same type at the key path.
   * @param {FieldKeyPath} keyPath Key path.
   * @param {string} type Error type.
   * @param {string} message Message.
   */
  const add = (keyPath, type, message) => {
    const key = JSON.stringify([keyPath, type]);

    if (!errors.has(key)) {
      errors.set(key, { keyPath, type, message });
    }
  };

  return {
    add,
    // eslint-disable-next-line jsdoc/require-jsdoc
    addMissing: (keyPath, fieldConfig) => {
      add(keyPath, 'valueMissing', getFlagMessage('valueMissing', fieldConfig));
      containers.add(keyPath);
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    addMismatch: (keyPath, message = 'The value has the wrong type for this field.') => {
      add(keyPath, 'typeMismatch', message);
      containers.add(keyPath);
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    getErrors: (fields) => {
      /**
       * Get the position of the top-level field an error is about.
       * @param {ContentValidationError} error Error.
       * @returns {number} Position.
       */
      const getPosition = ({ keyPath }) => {
        const index = fields.findIndex(({ name }) => isKeyPathWithin(keyPath, name));

        return index === -1 ? fields.length : index;
      };

      return [...errors.values()]
        .filter(
          ({ keyPath }) =>
            ![...containers].some((container) => keyPath.startsWith(`${container}.`)),
        )
        .sort((a, b) => getPosition(a) - getPosition(b));
    },
  };
};
