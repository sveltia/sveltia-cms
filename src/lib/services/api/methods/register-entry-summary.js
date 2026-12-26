import { isObject } from '@sveltia/utils/object';

import { isReactComponent } from '$lib/services/api/react';
import { preloadReactDom } from '$lib/services/api/react-dom';
import { customEntrySummaryRegistry } from '$lib/services/api/registries';
import { assertOption } from '$lib/services/api/validate';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { CustomEntrySummaryOptions } from '../../../types/public';
 */
// Don’t use `$lib` in `from` above, or type declarations will not be exported

/**
 * Register a custom React component that replaces the text of the entries of an entry collection in
 * the entry list. Registering the same collection again replaces the previous component. The entry
 * list is updated right away if it’s already shown.
 * @param {CustomEntrySummaryOptions} options Options.
 * @throws {TypeError} If `options` is not an object, `collection` is not a non-empty string or
 * `component` is not a React component.
 * @see https://sveltiacms.app/docs/api/entry-summaries
 */
const registerEntrySummary = (options) => {
  assertOption(isObject(options), 'registerEntrySummary', 'options', 'an object');

  const { collection, component } = options;

  assertOption(
    isNonEmptyString(collection),
    'registerEntrySummary',
    'collection',
    'a non-empty string',
  );
  assertOption(
    isReactComponent(component),
    'registerEntrySummary',
    'component',
    'a React component',
  );

  customEntrySummaryRegistry.set(collection, component);
  // The component receives plain objects, so only the renderer is needed
  preloadReactDom();
};

// Export the function this way instead of `export const` to prevent the annotations from being
// stripped in the generated `register-entry-summary.d.ts` file
export { registerEntrySummary };
