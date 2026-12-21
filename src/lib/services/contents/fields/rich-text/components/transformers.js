import { createInlineMatcher } from '$lib/services/contents/fields/rich-text/components/inline-pattern';
import { isWithinLiteralBlock } from '$lib/services/contents/fields/rich-text/components/literal-blocks';
import { getPropsFromMatch } from '$lib/services/contents/fields/rich-text/components/props';
import {
  isInlineComponentDef,
  normalizeProps,
} from '$lib/services/contents/fields/rich-text/components/utils';
import { getRegex } from '$lib/services/utils/regex';

/**
 * @import { LexicalNode } from 'lexical';
 * @import {
 * MultilineElementTransformer,
 * TextMatchTransformer,
 * Transformer,
 * } from '@lexical/markdown';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 */

/**
 * Create a singleline/inline or multiline transformer for the given component definition.
 * @param {object} args Arguments.
 * @param {ResolvedEditorComponentDefinition} args.componentDef Component definition passed with the
 * `CMS.registerEditorComponent()` API.
 * @param {any} args.CustomNode Lexical node class implementation.
 * @returns {Transformer} Transformer.
 * @see https://decapcms.org/docs/custom-widgets/#registereditorcomponent
 * @see https://sveltiacms.app/docs/api/editor-components
 * @see https://lexical.dev/docs/packages/lexical-markdown#transformers
 * @see https://lexical.dev/docs/api/modules/lexical_markdown
 * @see https://github.com/sveltia/sveltia-cms/issues/410
 * @see https://github.com/decaporg/decap-cms/issues/1044
 * @see https://github.com/facebook/lexical/blob/main/packages/lexical-playground/src/plugins/MarkdownTransformers/index.ts#L75-L97
 * @see https://github.com/facebook/lexical/blob/main/packages/lexical-markdown/src/MarkdownTransformers.ts#L81-L148
 * @see https://github.com/facebook/lexical/blob/main/packages/lexical-markdown/src/MarkdownTransformers.ts#L376-L457
 * @see https://github.com/facebook/lexical/blob/main/packages/lexical-markdown/src/__tests__/unit/LexicalMarkdown.test.ts#L86-L115
 * @see https://github.com/facebook/lexical/blob/main/packages/lexical-markdown/src/__tests__/unit/LexicalMarkdown.test.ts#L117-L224
 */
export const createTransformer = ({ componentDef, CustomNode }) => {
  const {
    id: componentName,
    pattern,
    toBlock,
    inlinePattern,
    writeWithSource,
    divider,
  } = componentDef;

  // Neither global nor sticky, so `lastIndex` isn’t carried over from one match to the next
  const nonGlobalPattern = /** @type {RegExp} */ (getRegex(pattern));
  /**
   * Whether the given node is an instance of {@link CustomNode}.
   * @param {LexicalNode} node Node.
   * @returns {boolean} Result.
   */
  const isCustomNode = (node) => node instanceof CustomNode && node.getType() === componentName;

  /**
   * Create a node for an instance found in the document. A component written as a tag keeps its
   * source, as there is more than one way to write it, e.g. with another attribute order or
   * quotes.
   * @param {Record<string, any>} props Field values.
   * @param {RegExpMatchArray} match Match.
   * @returns {any} Node.
   */
  const createNode = (props, match) => {
    const node = new CustomNode(props);

    if (writeWithSource) {
      [, node.__source] = match;
    }

    return node;
  };

  /**
   * Convert the given node to Markdown.
   * @param {LexicalNode} node Node.
   * @returns {string | null} Markdown string.
   */
  const exportNode = (node) => {
    if (isCustomNode(node)) {
      const { __props: props, __source: source } = /** @type {any} */ (node);
      const values = normalizeProps(props ?? {});

      // Only a component written as a tag has a source
      return source && writeWithSource ? writeWithSource(values, source) : toBlock(values);
    }

    return null;
  };

  if (!isInlineComponentDef(componentDef)) {
    return /** @type {MultilineElementTransformer} */ ({
      /* eslint-disable jsdoc/require-jsdoc */
      type: 'multiline-element',
      dependencies: [CustomNode],
      // Match every line to check for a multiline pattern. It’s not great for performance, but
      // (part of) the developer-defined `pattern` cannot be used because it can be complex
      regExpStart: /^./,
      regExpEnd: { optional: true, regExp: /.$/ },
      handleImportAfterStartMatch: ({ lines, rootNode, startLineIndex }) => {
        const fullString = lines.slice(startLineIndex).join('\n');
        const [matchString] = fullString.match(nonGlobalPattern) ?? [];

        if (!matchString || !fullString.startsWith(matchString)) {
          return null;
        }

        const matchArray = matchString.match(nonGlobalPattern);
        // A newline at the end of the match only ends its last line
        const matchLines = matchString.replace(/\n$/, '').split('\n');
        const endLineIndex = startLineIndex + matchLines.length - 1;

        // The node replaces every line the match spans, so leave a match followed by any text on
        // its last line as text, like one preceded by text on its first line, rather than drop that
        // text, e.g. ` trailing` in `<aside>Note</aside> trailing`. The lines then round-trip as is
        if (lines[endLineIndex].slice(/** @type {string} */ (matchLines.at(-1)).length).trim()) {
          return null;
        }

        // A divider within code or HTML is part of it, and taking it out would change the block
        if (divider && isWithinLiteralBlock(lines, startLineIndex)) {
          return null;
        }

        if (!matchArray) {
          // this should not happen
          return [false, endLineIndex];
        }

        const props = getPropsFromMatch(componentDef, matchArray);

        // `fromBlock` has thrown, so leave the lines as text
        if (!props) {
          return null;
        }

        rootNode.append(createNode(props, matchArray));

        return [true, endLineIndex];
      },
      // The node is created on import by `handleImportAfterStartMatch` above. `false` also makes
      // the Markdown shortcuts skip the transformer, which would otherwise remove the first
      // character of a line typed with a space or Enter after it, as `regExpStart` matches any
      // character
      replace: () => false,
      export: exportNode,
      /* eslint-enable jsdoc/require-jsdoc */
    });
  }

  return /** @type {TextMatchTransformer} */ ({
    /* eslint-disable jsdoc/require-jsdoc */
    type: 'text-match',
    dependencies: [CustomNode],
    // A pattern-based inline component is only matched where its trigger text is found, if any
    importRegExp: inlinePattern
      ? createInlineMatcher(nonGlobalPattern, inlinePattern)
      : nonGlobalPattern,
    regExp: nonGlobalPattern,
    replace: (textNode, matchArray) => {
      const props = getPropsFromMatch(componentDef, matchArray);

      // `fromBlock` has thrown, so leave the text as is
      if (props) {
        textNode.replace(createNode(props, matchArray));
      }
    },
    export: exportNode,
    /* eslint-enable jsdoc/require-jsdoc */
  });
};
