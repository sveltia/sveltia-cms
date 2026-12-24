/**
 * Letting the syntax of a rich text field add to its statements, like the `import` statement an
 * editor component needs, when the component is inserted.
 */

import { $createSyntaxNode as createSyntaxNode, $isSyntaxNode as isSyntaxNode } from '@sveltia/ui';
import {
  $createParagraphNode as createParagraphNode,
  getNearestEditorFromDOMNode,
  $getRoot as getRoot,
  $isElementNode as isElementNode,
} from 'lexical';

import { getEntryDraftByElement } from '$lib/services/contents/draft/state.svelte';
import { reportSyntaxError } from '$lib/services/contents/fields/rich-text/components/syntax-calls';
import { getRootFieldName } from '$lib/services/contents/fields/rich-text/components/utils';

/**
 * @import { LexicalNode } from 'lexical';
 * @import { CmsEditorSyntax, EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Check if the given node is a block of statements, like the `import` and `export` ones of MDX.
 * @param {LexicalNode | null} node Node.
 * @returns {node is LexicalNode} Result.
 */
const isStatementNode = (node) => isSyntaxNode(node) && node.isStatement();

/**
 * Put the given source in a new block of statements, after the given block, or at the top of the
 * editor without one.
 * @param {string} source Source.
 * @param {LexicalNode | undefined} previousBlock Block to add the new one after.
 * @returns {LexicalNode} New block.
 */
const insertBlock = (source, previousBlock) => {
  const paragraph = createParagraphNode().append(createSyntaxNode(source));
  const firstBlock = getRoot().getFirstChild();

  if (previousBlock) {
    previousBlock.insertAfter(paragraph);
  } else if (firstBlock) {
    firstBlock.insertBefore(paragraph);
  } else {
    getRoot().append(paragraph);
  }

  return paragraph;
};

/**
 * Call the `onInsertComponent` function of the syntax with the blocks of statements at the top of
 * the current rich text editor, and make the blocks those it returns. It has to be called within an
 * update.
 * @param {Pick<CmsEditorSyntax, 'onInsertComponent'> & { name?: string }} syntax Syntax.
 * @param {Parameters<NonNullable<CmsEditorSyntax['onInsertComponent']>>[0]['component']} component
 * Component about to be inserted.
 */
const addToStatements = (syntax, component) => {
  const statementNodes = getRoot()
    .getChildren()
    .filter(isElementNode)
    .map((block) => block.getFirstChild())
    .filter(isStatementNode);

  /** @type {string[] | undefined} */
  let sources;

  try {
    sources = syntax.onInsertComponent?.({
      component,
      statements: statementNodes.map((node) => node.getTextContent()),
    });
  } catch (ex) {
    // The component is inserted anyway
    reportSyntaxError(syntax, 'onInsertComponent', ex);
  }

  if (!Array.isArray(sources) || !sources.every((source) => typeof source === 'string')) {
    return;
  }

  /** @type {LexicalNode | undefined} */
  let lastBlock;

  sources.forEach((source, index) => {
    const node = statementNodes[index];

    if (!node) {
      lastBlock = insertBlock(source, lastBlock);

      return;
    }

    lastBlock = /** @type {LexicalNode} */ (node.getParent());

    if (source !== node.getTextContent()) {
      node.replace(createSyntaxNode(source));
    }
  });

  statementNodes.slice(sources.length).forEach((node) => {
    const block = /** @type {import('lexical').ElementNode} */ (node.getParent());

    node.remove();

    if (!block.getTextContent().trim()) {
      block.remove();
    }
  });
};

/**
 * Let the syntax add to the statements of the rich text field an editor component is inserted in.
 * The component can be nested in another one, whose content is edited in an editor of its own, but
 * a statement can only be at the top level, so it’s added to the editor of the root field.
 * @param {object} args Arguments.
 * @param {Pick<CmsEditorSyntax, 'onInsertComponent'>} args.syntax Syntax.
 * @param {Parameters<NonNullable<CmsEditorSyntax['onInsertComponent']>>[0]['component']}
 * args.component Component about to be inserted.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field the component is inserted in.
 */
export const updateStatements = ({ syntax, component, draft, locale, keyPath }) => {
  const rootName = getRootFieldName(keyPath);

  // The same entry can be open in two panes, and another one in a dialog
  const selector = [
    `[data-locale="${CSS.escape(locale)}"]`,
    `[data-key-path="${CSS.escape(rootName)}"]`,
    '[data-lexical-editor]',
  ].join(' ');

  const element = [...document.querySelectorAll(selector)].find(
    (editorElement) => getEntryDraftByElement(editorElement)?.current === draft,
  );

  const editor = element ? getNearestEditorFromDOMNode(element) : null;

  // Within the update inserting the component, if it’s in the same editor, so both are undone at
  // once
  editor?.update(() => {
    addToStatements(syntax, component);
  });
};
