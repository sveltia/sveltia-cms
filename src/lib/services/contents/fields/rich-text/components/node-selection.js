import {
  $getSelection as getSelection,
  $isNodeSelection as isNodeSelection,
  $isRangeSelection as isRangeSelection,
} from 'lexical';

/**
 * @import { LexicalEditor, NodeKey } from 'lexical';
 */

/**
 * Mark the element of a node with the `selected` class while the node itself is selected, e.g. when
 * the caret is moved onto it with an arrow key. The caret isn’t shown then, and Lexical doesn’t
 * mark a decorator node on its own.
 * @param {object} args Arguments.
 * @param {LexicalEditor} args.editor Editor the node is in.
 * @param {NodeKey} args.key Key of the node.
 * @param {HTMLElement} args.element Element of the node.
 * @returns {() => void} Function to stop following the selection.
 */
export const followNodeSelection = ({ editor, key, element }) =>
  editor.registerUpdateListener(({ editorState }) => {
    element.classList.toggle(
      'selected',
      editorState.read(() => {
        const selection = getSelection();

        return isNodeSelection(selection) && selection.has(key);
      }),
    );
  });

/**
 * Collapse the selection to its end, so a node inserted next goes after the selected text rather
 * than in place of it. Must be called within an editor update.
 */
export const collapseSelection = () => {
  const selection = getSelection();

  if (isRangeSelection(selection) && !selection.isCollapsed()) {
    const { key, offset, type } = selection.isBackward() ? selection.anchor : selection.focus;

    selection.anchor.set(key, offset, type);
    selection.focus.set(key, offset, type);
  }
};
