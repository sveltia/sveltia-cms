/**
 * Find the instances of editor components in the HTML value of a RichText field.
 */

import { getPropsFromElement } from '$lib/services/contents/fields/rich-text/components/props';

/**
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 */

/**
 * @typedef {object} ElementInstance
 * @property {ResolvedEditorComponentDefinition} def Component definition.
 * @property {Record<string, any>} props Field values.
 * @property {Element} element Element.
 */

/**
 * Find the instances among the descendants of the given node, in the order they appear. As in the
 * editor, the content of an instance is part of it, and the first definition that matches wins.
 * @param {ParentNode} parent Parent node.
 * @param {ResolvedEditorComponentDefinition[]} defs Component definitions.
 * @returns {ElementInstance[]} Instances.
 */
export const findElementInstances = (parent, defs) =>
  [...parent.children].flatMap((element) => {
    /** @type {Record<string, any> | undefined} */
    let props;

    const def = defs.find((d) => {
      props = getPropsFromElement(d, element);

      return !!props;
    });

    return def
      ? [{ def, props: /** @type {Record<string, any>} */ (props), element }]
      : findElementInstances(element, defs);
  });
