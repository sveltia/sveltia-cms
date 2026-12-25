import { isObject } from '@sveltia/utils/object';

import { defaultValueProviderRegistry } from '$lib/services/api/registries';
import { assertOption, assertValid } from '$lib/services/api/validate';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { CustomDefaultValueProvider } from '../../../types/public';
 */
// Don’t use `$lib` in `from` above, or type declarations will not be exported

/**
 * Register a provider of default values for the fields of a new entry, computed when the entry is
 * created. Multiple providers can be registered; they are all run, and a later one overrides an
 * earlier one for the same field.
 * @param {CustomDefaultValueProvider} provider Provider.
 * @throws {TypeError} If the provider is not an object, `getValues` is not a function, `collection`
 * or `file` is given but not a non-empty string, or `file` is given without `collection`.
 * @see https://sveltiacms.app/docs/api/default-values
 */
const registerDefaultValueProvider = (provider) => {
  if (!isObject(provider)) {
    throw new TypeError('The default value provider must be an object');
  }

  const { collection, file, getValues } = /** @type {CustomDefaultValueProvider} */ (provider);

  assertOption(
    typeof getValues === 'function',
    'registerDefaultValueProvider',
    'getValues',
    'a function',
  );

  assertOption(
    collection === undefined || isNonEmptyString(collection),
    'registerDefaultValueProvider',
    'collection',
    'a non-empty string',
  );

  assertOption(
    file === undefined || isNonEmptyString(file),
    'registerDefaultValueProvider',
    'file',
    'a non-empty string',
  );

  assertValid(
    file === undefined || collection !== undefined,
    'The `file` option for `CMS.registerDefaultValueProvider()` requires the `collection` option',
  );

  defaultValueProviderRegistry.add(/** @type {CustomDefaultValueProvider} */ (provider));
};

// Export the function this way instead of `export const` to prevent the annotations from being
// stripped in the generated `register-default-value-provider.d.ts` file
export { registerDefaultValueProvider };
