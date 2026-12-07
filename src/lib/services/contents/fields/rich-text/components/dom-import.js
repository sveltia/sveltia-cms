import { getPropsFromMatch } from '$lib/services/contents/fields/rich-text/components/props';
import {
  getComponentFieldList,
  getNoAsset,
} from '$lib/services/contents/fields/rich-text/previews/components';
import { getRegex } from '$lib/services/utils/regex';

/**
 * @import { ReactElement } from 'react';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 */

/**
 * Importer of pasted elements for an editor component without the HTML syntax.
 * @typedef {object} PastedElementImporter
 * @property {string} tagName Name of the HTML tag the component renders, e.g. `img`.
 * @property {(element: HTMLElement) => Record<string, any> | undefined} getProps Function to get
 * the field values of the component from a pasted element of that type, or `undefined` if the
 * element is not an instance of the component.
 */

const TAG_NAME_REGEX = /^<(?<tagName>[a-z]+)/i;
/**
 * Types of the element properties that can be field values, unlike a method like `click` or an
 * object like `style`.
 */
const FIELD_VALUE_TYPES = ['string', 'number', 'boolean'];

/**
 * Get the name of the HTML tag that a component renders, so that the equivalent tag in a pasted
 * HTML document can be converted back to the component.
 * @param {string | HTMLElement | ReactElement | undefined} preview Return value of the component’s
 * `toPreview()` method, if any.
 * @param {string | undefined} block Return value of the component’s `toBlock()` method, if it
 * could be called.
 * @returns {string | undefined} Tag name, e.g. `img`, or `undefined` if it cannot be determined,
 * including when the preview is a React element.
 */
export const getTagName = (preview, block) => {
  // An element preview, e.g. an element with a Svelte or Vue component mounted on it. Duck typing
  // is used here because the DOM globals are unavailable outside a browser context
  if (preview && typeof preview === 'object' && 'localName' in preview) {
    return /** @type {HTMLElement} */ (preview).localName;
  }

  if (typeof preview === 'string') {
    return (
      preview.trim().match(TAG_NAME_REGEX)?.groups?.tagName ??
      (typeof block === 'string' ? block.trim().match(TAG_NAME_REGEX)?.groups?.tagName : undefined)
    );
  }

  return undefined;
};

/**
 * Call a method of a component with empty field values, to learn the HTML tag it renders. A method
 * that needs the values can throw, e.g. by reading a property of `undefined`. The tag is then left
 * unknown, rather than the error breaking the editor, which creates the node class of every
 * registered component, whether an entry uses it or not.
 * @param {((props: Record<string, any>, ...args: any[]) => any) | undefined} method `toPreview()`
 * or `toBlock()`.
 * @param {any[]} [args] Other arguments, e.g. the asset getter and field list for `toPreview()`.
 * @returns {any} Return value, or `undefined` if the method is missing or has thrown.
 */
export const callWithEmptyProps = (method, args = []) => {
  try {
    return method?.({}, ...args);
  } catch {
    return undefined;
  }
};

/**
 * Create an importer of pasted elements for a component without the HTML syntax, by guessing the
 * element from its preview. A pasted element of that type is an instance of the component if its
 * whole HTML matches the component’s `pattern`, or if every field is a primitive property of the
 * element, e.g. `src` and `alt` of an `<img>`. Otherwise, it’s left to the editor, so a plain link
 * stays a link rather than becoming a component that has lost the URL (#1225). A component with the
 * HTML syntax is imported with `getPropsFromElement()` instead.
 * @param {ResolvedEditorComponentDefinition} componentDef Component definition.
 * @returns {PastedElementImporter | undefined} Importer, or `undefined` if the element cannot be
 * guessed.
 */
export const createPastedElementImporter = (componentDef) => {
  const { fields, pattern, toBlock, toPreview } = componentDef;

  const tagName = getTagName(
    callWithEmptyProps(toPreview, [getNoAsset, getComponentFieldList(componentDef)]),
    callWithEmptyProps(toBlock),
  );

  if (!tagName) {
    return undefined;
  }

  // Neither global nor sticky, so `lastIndex` isn’t carried over from one element to the next
  const elementPattern = /** @type {RegExp} */ (getRegex(pattern));

  return {
    tagName,
    /**
     * Get the field values of the component from a pasted element.
     * @param {HTMLElement} element Element.
     * @returns {Record<string, any> | undefined} Values, or `undefined` if the element is not an
     * instance of the component.
     */
    getProps: (element) => {
      const html = element.outerHTML.trim();
      const match = html.match(elementPattern);

      if (match?.[0] === html) {
        return getPropsFromMatch(componentDef, match);
      }

      const values = /** @type {Record<string, any>} */ (element);

      // A component without fields can’t tell its element from any other
      if (
        fields.length &&
        fields.every(({ name }) => FIELD_VALUE_TYPES.includes(typeof values[name]))
      ) {
        return Object.fromEntries(fields.map(({ name }) => [name, values[name]]));
      }

      return undefined;
    },
  };
};
