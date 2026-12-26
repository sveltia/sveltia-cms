import { convertExpandedValues } from '$lib/services/contents/fields/expanded';
import { normalizeProps } from '$lib/services/contents/fields/rich-text/components/utils';
import { convertImmutable } from '$lib/services/utils/immutable';

/**
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import { EditorComponentDefinition } from '$lib/types/public';
 */

/**
 * Convert the images written as a string, before the `fields` option was added to an Image field of
 * the component, to the object the field holds now, and any Immutable collection given by developer
 * code to a plain object or array.
 * @template T
 * @param {T} props Values. Anything but an object is returned as is.
 * @param {EditorComponentDefinition['fields']} [fields] Fields of the component.
 * @returns {T} Converted values.
 */
const convertProps = (props, fields = []) =>
  /** @type {any} */ (convertExpandedValues(/** @type {any} */ (convertImmutable(props)), fields));

/**
 * Get the field values of an editor component from a match of its `pattern`, using the `fromBlock`
 * option, or the named capture groups without it. `fromBlock` is developer code, which can throw on
 * content it wasn’t written for, e.g. `decodeURI()` on a malformed URL; the match is then not
 * treated as an instance of the component, rather than failing the whole editor or preview.
 * @param {Pick<EditorComponentDefinition, 'fromBlock'> &
 * Partial<Pick<EditorComponentDefinition, 'fields'>>} componentDef Component definition.
 * @param {RegExpMatchArray} match Match of the component’s `pattern`.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if `fromBlock` has thrown.
 */
export const getPropsFromMatch = ({ fromBlock, fields }, match) => {
  try {
    return convertProps(fromBlock?.(match) ?? match.groups ?? {}, fields);
  } catch {
    return undefined;
  }
};

/**
 * Get the field values of an editor component from an element, using the `htmlSelector` and
 * `fromBlockHTML` options, which the component must have. As with {@link getPropsFromMatch}, an
 * element `fromBlockHTML` throws on is not an instance of the component.
 * @param {Pick<EditorComponentDefinition, 'htmlSelector' | 'fromBlockHTML'> &
 * Partial<Pick<EditorComponentDefinition, 'fields'>>} componentDef Component definition.
 * @param {Element} element Element.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if the element doesn’t match
 * the selector, or `fromBlockHTML` has rejected it or thrown.
 */
export const getPropsFromElement = ({ htmlSelector, fromBlockHTML, fields }, element) => {
  if (!element.matches(/** @type {string} */ (htmlSelector))) {
    return undefined;
  }

  try {
    const fromElement = /** @type {NonNullable<EditorComponentDefinition['fromBlockHTML']>} */ (
      fromBlockHTML
    );

    return convertProps(fromElement(/** @type {HTMLElement} */ (element)), fields);
  } catch {
    return undefined;
  }
};

/**
 * Write an editor component in Markdown with the given field values.
 * @param {Pick<ResolvedEditorComponentDefinition, 'toBlock' | 'writeWithSource'>} componentDef
 * Component definition.
 * @param {Record<string, any> | undefined} props Values, which can include internal ones.
 * @param {string} [source] Current source of the instance, if any, which a component written as a
 * tag follows the style of.
 * @returns {string} Markdown. `toBlock` is developer code, so it can be anything else.
 */
export const writeComponent = ({ toBlock, writeWithSource }, props, source) => {
  const values = normalizeProps(props ?? {});

  // Only a component written as a tag has the function
  return source && writeWithSource ? writeWithSource(values, source) : toBlock(values);
};
