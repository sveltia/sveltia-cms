import equal from 'fast-deep-equal';

import { normalizeContent } from '$lib/services/contents/draft/create/normalize';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { getContentByPrefix } from '$lib/services/contents/entry/key-paths';
import { convertExpandedValues } from '$lib/services/contents/fields/expanded';
import {
  flattenKeys,
  isPlainObject,
  isThenable,
  unflattenKeys,
  unflattenMap,
} from '$lib/services/utils/object';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 * @import {
 * EditorComponentDefinition,
 * EditorComponentInsertContext,
 * Field,
 * RawEntryContent,
 * } from '$lib/types/public';
 */

/**
 * Remove the values of a rich text editor component from the given flattened value map, e.g. the
 * `extraValues` or the validities of a locale in an entry draft. The map is modified in place.
 * @param {Record<string, any> | undefined} valueMap Flattened value map.
 * @param {string} keyPathPrefix Key path prefix of the component, e.g. `body:c12:`.
 */
export const deleteKeysByPrefix = (valueMap, keyPathPrefix) => {
  Object.keys(valueMap ?? {}).forEach((key) => {
    if (key.startsWith(keyPathPrefix)) {
      delete (/** @type {Record<string, any>} */ (valueMap)[key]);
    }
  });
};

/**
 * Remove the values of a rich text editor component’s own fields from the given flattened value
 * map, leaving those of the components nested in its rich text fields, whose keys carry a prefix
 * of their own, e.g. `body:c12:text:c34:alt` within `body:c12:`. The map is modified in place.
 * @param {Record<string, any>} valueMap Flattened value map.
 * @param {string} keyPathPrefix Key path prefix of the component, e.g. `body:c12:`.
 */
export const deleteOwnKeysByPrefix = (valueMap, keyPathPrefix) => {
  Object.keys(valueMap).forEach((key) => {
    if (key.startsWith(keyPathPrefix) && !key.slice(keyPathPrefix.length).includes(':')) {
      delete valueMap[key];
    }
  });
};

/**
 * Flatten the values of a rich text editor component, and prefix the keys with the component’s key
 * path prefix, so they can be stored in the `extraValues` of an entry draft.
 * @param {Record<string, any>} values Component values.
 * @param {string} keyPathPrefix Key path prefix of the component, e.g. `body:c12:`.
 * @returns {Record<string, any>} Flattened value map.
 */
export const flattenWithPrefix = (values, keyPathPrefix) =>
  Object.fromEntries(
    Object.entries(flattenKeys(values)).map(([key, value]) => [`${keyPathPrefix}${key}`, value]),
  );

/**
 * Get the values of a rich text editor component from the given flattened value map, e.g. the
 * `extraValues` of a locale in an entry draft, without the component’s key path prefix.
 * @param {Record<string, any>} valueMap Flattened value map.
 * @param {string} keyPathPrefix Key path prefix of the component, e.g. `body:c12:`.
 * @returns {RawEntryContent} Component values (unflattened).
 */
export const getValuesByPrefix = (valueMap, keyPathPrefix) =>
  unflattenMap(getContentByPrefix(valueMap, keyPathPrefix));

/**
 * Reconcile the values of a rich text editor component, as parsed from the document, with the
 * component’s field definitions, which may have changed since the document was written. A freshly
 * inserted component without values gets the default values. Unlike an entry draft, missing values
 * are not filled in, because these values live in the document text and doing so would rewrite it
 * just by opening the entry.
 * @param {object} args Arguments.
 * @param {Record<string, any> | undefined} args.values Component values. The component name is
 * added to them in place.
 * @param {Record<string, any>} [args.initialValues] Values a freshly inserted component starts
 * with in place of the defaults of the same top-level fields, as returned by the component’s
 * `onInsert` function. Ignored if `values` is given.
 * @param {Field[]} args.fields Field definitions of the component.
 * @param {string} args.componentName Component name.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {InternalLocaleCode} args.defaultLocale Default locale code.
 * @returns {Record<string, any>} Reconciled values: the given values themselves if nothing has
 * changed, or a new object otherwise, so a caller can tell whether to reassign them.
 */
export const reconcileComponentValues = ({
  values,
  initialValues,
  fields,
  componentName,
  locale,
  defaultLocale,
}) => {
  const _values = convertExpandedValues(
    /** @type {Record<string, any>} */ (
      values ?? {
        // The component values live in the document of the locale they’re inserted in, so they have
        // no i18n options of their own: give them the defaults in every locale, rather than only in
        // the default locale as with an entry field without the `i18n` option
        ...unflattenKeys(
          // A component’s fields can’t be left unset
          getDefaultValues({ fields, locale, defaultLocale: locale, allowUnset: false }),
        ),
        ...initialValues,
      }
    ),
    fields,
  );

  _values.__sc_component_name = componentName;

  /** @type {Record<string, any>} */
  const normalizedValues = unflattenKeys(
    normalizeContent({
      fields,
      content: flattenKeys(_values),
      locale,
      defaultLocale,
      fillDefaults: false,
    }),
  );

  // `normalizeContent()` is idempotent, but a fresh object every time would make a caller that
  // reassigns the values react to them forever
  return equal(normalizedValues, _values) ? _values : normalizedValues;
};

/**
 * Get the values a field-based editor component starts with when it’s inserted from the toolbar,
 * by calling its `onInsert` function with the content it replaces.
 * @param {EditorComponentDefinition['onInsert']} onInsert Function given with the component
 * definition.
 * @param {EditorComponentInsertContext} context Content selected in the editor when the component
 * was inserted.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if the function returns
 * anything other than a plain object, or throws, in which case the component starts with the
 * default values. A function returning a promise or another thenable is reported as an error, as it
 * must be synchronous.
 */
export const getInitialComponentValues = (onInsert, context) => {
  /** @type {unknown} */
  let data;

  try {
    data = onInsert?.(context);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(error);

    return undefined;
  }

  if (isThenable(data)) {
    // Avoid an unhandled rejection
    data.then(undefined, () => undefined);

    // eslint-disable-next-line no-console
    console.error(
      new TypeError(
        'The `onInsert` function of a field-based editor component must be synchronous',
      ),
    );

    return undefined;
  }

  return isPlainObject(data) ? data : undefined;
};
