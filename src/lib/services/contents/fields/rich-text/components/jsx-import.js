/**
 * Adding the `import` statement an editor component needs to the top of a rich text field holding
 * MDX.
 */

import { $createMdxNode as createMdxNode, $isMdxNode as isMdxNode } from '@sveltia/ui';
import {
  $createParagraphNode as createParagraphNode,
  getNearestEditorFromDOMNode,
  $getRoot as getRoot,
  $isElementNode as isElementNode,
} from 'lexical';

import { getEntryDraftByElement } from '$lib/services/contents/draft/state.svelte';
import { getRootFieldName } from '$lib/services/contents/fields/rich-text/options';

/**
 * @import { LexicalNode } from 'lexical';
 * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import { FieldKeyPath, JsxComponentOptions } from '$lib/types/public';
 */

/**
 * Check if the given node is a block of `import` and `export` statements.
 * @param {LexicalNode | null} node Node.
 * @returns {node is LexicalNode} Result.
 */
const isStatementNode = (node) => isMdxNode(node) && node.isEsm();

/**
 * Check if the given statements import or declare the given name. The name can also be in a string,
 * e.g. a path, or a comment, or be imported under another name with `as`.
 * @param {string} statements Source of the statements.
 * @param {string} name Name.
 * @returns {boolean} Result.
 */
const hasName = (statements, name) =>
  statements
    .replace(
      /"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|`(?:[^`\\]|\\[^])*`|\/\*[^]*?\*\/|\/\/.*/g,
      ' ',
    )
    .replace(/[\w$]+\s+as\s+/g, '')
    .split(/[^\w$]+/)
    .includes(name);

/**
 * Add an `import` statement to the top of the current rich text editor, after any existing ones,
 * unless the name is there already. It has to be called within an update.
 * @param {JsxComponentOptions} options Component options.
 */
export const addImportStatement = ({ name, import: statement }) => {
  if (!statement) {
    return;
  }

  const root = getRoot();

  const statementNodes = root
    .getChildren()
    .map((block) => (isElementNode(block) ? block.getFirstChild() : null))
    .filter(isStatementNode);

  const [firstNode] = statementNodes;
  const source = statement.trim();
  // The object is imported for a name like `Tabs.Item`
  const [importName] = name.split('.');

  // A statement for a custom element, like `import './my-element.js'`, doesn’t have the name
  const hasImport = statementNodes.some((node) => {
    const text = node.getTextContent();

    return text.split('\n').includes(source) || hasName(text, importName);
  });

  if (hasImport) {
    return;
  }

  if (firstNode) {
    firstNode.replace(createMdxNode(`${firstNode.getTextContent()}\n${source}`));

    return;
  }

  const paragraph = createParagraphNode().append(createMdxNode(source));
  const firstBlock = root.getFirstChild();

  if (firstBlock) {
    firstBlock.insertBefore(paragraph);
  } else {
    root.append(paragraph);
  }
};

/**
 * Add an `import` statement to the rich text field an editor component is inserted in. The
 * component can be nested in another one, whose content is edited in an editor of its own, but a
 * statement can only be at the top level, so it’s added to the editor of the root field.
 * @param {object} args Arguments.
 * @param {JsxComponentOptions} args.jsx Component options.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field the component is inserted in.
 */
export const importComponent = ({ jsx, draft, locale, keyPath }) => {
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
    addImportStatement(jsx);
  });
};
