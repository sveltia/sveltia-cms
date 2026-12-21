import { isMdxMoreTag, MORE_TAG } from '$lib/services/contents/fields/rich-text/components/more';

/**
 * @import { LexicalNode } from 'lexical';
 * @import { MultilineElementTransformer, Transformer } from '@lexical/markdown';
 */

/**
 * Get the Lexical features of the More Tag that depend on the format of the field, to take the
 * place of the shared ones.
 * @param {object} features Shared features of the component.
 * @param {(props?: Record<string, any>, context?: any) => LexicalNode} features.createNode Function
 * to create a new node.
 * @param {Transformer} features.transformer Node transformer.
 * @param {object} options Options.
 * @param {string} [options.moreTag] How a new tag is written in the syntax of the field, for one
 * without HTML comments, like MDX.
 * @returns {{ createNode: (props?: Record<string, any>, context?: any) => LexicalNode } |
 * { transformer: MultilineElementTransformer }} Overrides.
 */
export const getMoreFeatureOverrides = ({ createNode, transformer }, { moreTag }) => {
  // MDX has no HTML comments, so a new More Tag is written as an expression comment. One read from
  // the content is kept as written
  if (moreTag) {
    return {
      /**
       * Create a new node.
       * @param {Record<string, any>} [props] Field properties.
       * @param {any} [context] Insertion context.
       * @returns {LexicalNode} Node.
       */
      createNode: (props, context) => createNode(props ?? { source: moreTag }, context),
    };
  }

  const multilineTransformer = /** @type {MultilineElementTransformer} */ (transformer);

  // The MDX form is only text in Markdown, so it’s not read there, and one pasted from an MDX field
  // is written in the Markdown form
  return {
    transformer: {
      ...multilineTransformer,
      /**
       * Import the tag, unless it’s written for MDX.
       * @type {MultilineElementTransformer['handleImportAfterStartMatch']}
       */
      handleImportAfterStartMatch: (args) =>
        isMdxMoreTag(args.lines[args.startLineIndex])
          ? null
          : multilineTransformer.handleImportAfterStartMatch?.(args),
      /**
       * Export the node as Markdown.
       * @param {LexicalNode} node Node.
       * @returns {string | null} Markdown, or `null` if the node is not a More Tag.
       */
      export: (node) => {
        const tag = /** @type {(node: LexicalNode) => string | null} */ (
          multilineTransformer.export
        )(node);

        return tag && isMdxMoreTag(tag) ? MORE_TAG : tag;
      },
    },
  };
};
