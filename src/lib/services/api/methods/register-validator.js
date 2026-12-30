import { isObject } from '@sveltia/utils/object';

import { validatorRegistry } from '$lib/services/api/registries';
import { assertOption, assertScope } from '$lib/services/api/validate';

/**
 * @import { CustomValidator } from '../../../types/public';
 */
// Don’t use `$lib` in `from` above, or type declarations will not be exported

/**
 * Register a validator run against an entry when it’s saved, in addition to the built-in field
 * validation. It can report errors on fields or about the whole entry. Multiple validators can be
 * registered; they are all run, and their messages are listed in the order of registration.
 * @param {CustomValidator} validator Validator.
 * @throws {TypeError} If the validator is not an object, `validate` is not a function, `collection`
 * or `file` is given but not a non-empty string, or `file` is given without `collection`.
 * @see https://sveltiacms.app/docs/api/validators
 */
const registerValidator = (validator) => {
  if (!isObject(validator)) {
    throw new TypeError('The validator must be an object');
  }

  const { collection, file, validate } = /** @type {CustomValidator} */ (validator);

  assertOption(typeof validate === 'function', 'registerValidator', 'validate', 'a function');

  assertScope('registerValidator', { collection, file });

  validatorRegistry.add(/** @type {CustomValidator} */ (validator));
};

// Export the function this way instead of `export const` to prevent the annotations from being
// stripped in the generated `register-validator.d.ts` file
export { registerValidator };
