/**
 * @import { EditorComponentDefinition } from '$lib/types/public';
 */

/**
 * Get the field values of an editor component from a match of its `pattern`, using the `fromBlock`
 * option, or the named capture groups without it. `fromBlock` is developer code, which can throw on
 * content it wasn’t written for, e.g. `decodeURI()` on a malformed URL; the match is then not
 * treated as an instance of the component, rather than failing the whole editor or preview.
 * @param {Pick<EditorComponentDefinition, 'fromBlock'>} componentDef Component definition.
 * @param {RegExpMatchArray} match Match of the component’s `pattern`.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if `fromBlock` has thrown.
 */
export const getPropsFromMatch = ({ fromBlock }, match) => {
  try {
    return fromBlock?.(match) ?? match.groups ?? {};
  } catch {
    return undefined;
  }
};

/**
 * Get the field values of an editor component from an element, using the `htmlSelector` and
 * `fromBlockHTML` options, which the component must have. As with {@link getPropsFromMatch}, an
 * element `fromBlockHTML` throws on is not an instance of the component.
 * @param {Pick<EditorComponentDefinition, 'htmlSelector' | 'fromBlockHTML'>} componentDef Component
 * definition.
 * @param {Element} element Element.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if the element doesn’t match
 * the selector, or `fromBlockHTML` has rejected it or thrown.
 */
export const getPropsFromElement = ({ htmlSelector, fromBlockHTML }, element) => {
  if (!element.matches(/** @type {string} */ (htmlSelector))) {
    return undefined;
  }

  try {
    return /** @type {NonNullable<EditorComponentDefinition['fromBlockHTML']>} */ (fromBlockHTML)(
      /** @type {HTMLElement} */ (element),
    );
  } catch {
    return undefined;
  }
};
