import { $getSelection as getSelection } from 'lexical';

import { createCustomNodeClass } from '$lib/components/contents/details/fields/rich-text/custom-node';
import { isImageComponentId } from '$lib/services/contents/fields/rich-text/components/image';
import { getMoreFeatureOverrides } from '$lib/services/contents/fields/rich-text/components/more-features';
import { collapseSelection } from '$lib/services/contents/fields/rich-text/components/node-selection';
import { createTransformer } from '$lib/services/contents/fields/rich-text/components/transformers';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { LexicalNode } from 'lexical';
 * @import { Transformer } from '@lexical/markdown';
 * @import { TextEditorComponentInsertionContext } from '@sveltia/ui';
 * @import {
 * CmsEditorSyntax,
 * ResolvedEditorComponentDefinition,
 * } from '$lib/types/private';
 */

/**
 * Custom Lexical node features.
 * @typedef {object} LexicalNodeFeatures
 * @property {any} node Lexical node class implementation.
 * @property {(props?: Record<string, any>, context?: TextEditorComponentInsertionContext) =>
 * LexicalNode} createNode Function to create a new node instance.
 * @property {Transformer} transformer Node transformer.
 */

/**
 * Cache the class and related features to avoid a Lexical error saying “Type ... In node CustomNode
 * does not match registered node CustomNode with the same type”.
 * @type {Map<string, LexicalNodeFeatures>}
 */
export const featureCacheMap = new Map();

/**
 * Dynamically create a custom {@link DecoratorNode} class and related features for the Lexical
 * editor to enable support for rich text editor components.
 * @param {ResolvedEditorComponentDefinition} componentDef Component definition passed with the
 * `CMS.registerEditorComponent()` API.
 * @returns {LexicalNodeFeatures} The {@link CustomNode} class, a method to create a new node, and
 * the transformer definition.
 * @see https://decapcms.org/docs/custom-widgets/#registereditorcomponent
 * @see https://sveltiacms.app/docs/api/editor-components
 */
export const createLexicalNodeFeatures = (componentDef) => {
  const CustomNode = createCustomNodeClass(componentDef);

  return {
    node: CustomNode,
    /**
     * Create a new node. A component with the `onInsert` option, created without data when it’s
     * inserted from the toolbar, remembers the selected content it replaces, which `onInsert`
     * receives. The function runs within the editor update that inserts the node, where the
     * selection can still be read.
     * @param {Record<string, any>} [props] Field properties.
     * @param {TextEditorComponentInsertionContext} [context] Insertion context, only given by the
     * editor when the node is about to be inserted in the rich text mode.
     * @returns {LexicalNode} Node.
     */
    createNode: (props, context) => {
      // A divider has no place to keep the selected text, unlike a component with `onInsert`
      if (componentDef.divider && context) {
        collapseSelection();
      }

      const node = new CustomNode(props);

      if (!props && (componentDef.inlinePattern?.onInsert ?? componentDef.onInsert)) {
        node.__replacedContent = {
          selectedText: getSelection()?.getTextContent() ?? '',
          selectedMarkdown: context?.getSelectedMarkdown() ?? '',
        };
      }

      return node;
    },
    transformer: createTransformer({ componentDef, CustomNode }),
  };
};

/**
 * Text editor component implementation.
 */
export class EditorComponent {
  /**
   * Create an `EditorComponent` instance.
   * @param {ResolvedEditorComponentDefinition} componentDef Component definition passed with the
   * `CMS.registerEditorComponent()` API.
   * @param {object} [options] Options.
   * @param {CmsEditorSyntax} [options.syntax] Syntax of the field the component is in, if any. It
   * can add to the component being inserted, like the `import` statement MDX needs, and convert
   * the built-in image components, which have to escape some text for it. The output of any other
   * component is up to its developer.
   * @param {(component: ResolvedEditorComponentDefinition) => void} [options.onInsert] Function
   * called when a component is inserted, to let the syntax add to the field.
   */
  constructor(componentDef, { syntax, onInsert } = {}) {
    const features = getOrCreate(featureCacheMap, componentDef.id, () =>
      createLexicalNodeFeatures(componentDef),
    );

    // The editor calls a component’s own `onInsert` function in place of inserting a node, while a
    // field-based component’s one only fills in the node, so it’s left to the node
    const { onInsert: _onInsert, ...options } = componentDef;

    Object.assign(this, { ...options, ...features });

    if (syntax?.onInsertComponent && onInsert) {
      Object.assign(this, {
        /**
         * Create a new node, and let the syntax add to the field if it’s about to be inserted.
         * @type {LexicalNodeFeatures['createNode']}
         */
        createNode: (props, context) => {
          if (context) {
            onInsert(componentDef);
          }

          return features.createNode(props, context);
        },
      });
    }

    if (componentDef.divider) {
      // Built on the instance, whose `createNode` may let the syntax add to the field
      const base = /** @type {LexicalNodeFeatures} */ (/** @type {unknown} */ (this));

      Object.assign(this, getMoreFeatureOverrides(base, { moreTag: syntax?.moreTag }));
    }

    if (syntax?.convertImage && isImageComponentId(componentDef.id)) {
      const { transformer } = features;

      // The features are shared with the fields holding Markdown, so leave them as they are
      Object.assign(this, {
        transformer: {
          ...transformer,
          /**
           * Export the node in the syntax.
           * @param {LexicalNode} node Node.
           * @returns {string | null} Source, or `null` if the node is not an image.
           */
          export: (node) => {
            const image = /** @type {{ export: (node: LexicalNode) => string | null }} */ (
              /** @type {unknown} */ (transformer)
            ).export(node);

            return image === null
              ? null
              : /** @type {NonNullable<typeof syntax.convertImage>} */ (syntax.convertImage)(image);
          },
        },
      });
    }
  }
}
