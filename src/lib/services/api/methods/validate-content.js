import { isObject } from '@sveltia/utils/object';

import { assertOption } from '$lib/services/api/validate';
import { checkContent } from '$lib/services/contents/check';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { ContentValidationResult, ValidateContentArgs } from '../../../types/public';
 */
// Don’t use `$lib` in `from` above, or type declarations will not be exported

/**
 * Check the content of an entry against the configuration of its collection, without saving
 * anything, e.g. in a CI script. It applies the same rules as the editor, including the validators
 * registered with `CMS.registerValidator()`, except those that need other entries, such as
 * uniqueness.
 *
 * It works in a running CMS, using its configuration, and without `CMS.init()`, using the given
 * configuration. In Node.js, register `happy-dom` globals before importing the package.
 * @param {ValidateContentArgs} args Arguments.
 * @returns {Promise<ContentValidationResult>} Result.
 * @throws {TypeError} If an argument is of the wrong type.
 * @throws {Error} If the configuration can’t be used, or the collection, file or locale is unknown.
 * As this is an async function, errors are thrown as rejections of the returned Promise.
 * @see https://sveltiacms.app/docs/api/content-validation
 */
const validateContent = async (args) => {
  const { config, collection, file, locale, data } = /** @type {ValidateContentArgs} */ (
    args ?? {}
  );

  assertOption(isNonEmptyString(collection), 'validateContent', 'collection', 'a non-empty string');
  // An array is the content of a file whose only field is a List field with the `root` option
  assertOption(isObject(data) || Array.isArray(data), 'validateContent', 'data', 'an object');
  assertOption(config === undefined || isObject(config), 'validateContent', 'config', 'an object');

  assertOption(
    file === undefined || isNonEmptyString(file),
    'validateContent',
    'file',
    'a non-empty string',
  );

  assertOption(
    locale === undefined || isNonEmptyString(locale),
    'validateContent',
    'locale',
    'a non-empty string',
  );

  return checkContent({ config, collection, file, locale, data });
};

// Export the function this way instead of `export const` to prevent the annotations from being
// stripped in the generated `validate-content.d.ts` file
export { validateContent };
