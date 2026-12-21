import { matchesShortcuts } from '@sveltia/utils/events';

import { SAVE_SHORTCUT } from '$lib/services/app/shortcuts';

/**
 * Shortcuts that would undo or redo a change in the outer editor.
 */
const HISTORY_SHORTCUTS = 'Accel+Y Accel+Z Accel+Shift+Z';

/**
 * Shortcuts that would select or edit the content of the outer editor at its selection. A cut or
 * paste event fired in the block bubbles up to that editor too, as does a copy event, which would
 * replace the clipboard with its selection.
 */
const SELECTION_SHORTCUTS = [
  'Accel+A Accel+B Accel+I Accel+U',
  // Clipboard, including Paste and Match Style on macOS and the Insert key on Windows and Linux
  'Accel+C Accel+X Accel+V Accel+Shift+V Meta+Alt+Shift+V Ctrl+Insert Shift+Insert Shift+Delete',
].join(' ');

/**
 * Shortcuts that would edit or select the content of the outer editor if the browser acted on them.
 */
const EDITING_SHORTCUTS = `${SELECTION_SHORTCUTS} ${HISTORY_SHORTCUTS}`;

/**
 * Handle a key pressed within an editor component block, once the field controls in it have
 * handled the key. The block is a non-editable island in the outer rich text editor, so the key
 * must not reach the outer editor, while the controls in the block still get it. A shortcut with
 * the Control or Command key is left to the browser and the app unless it’s an editing one.
 * @param {KeyboardEvent} event `keydown` event.
 * @param {object} options Options.
 * @param {HTMLElement | undefined} options.wrapper Element wrapping the block.
 * @param {boolean} options.readonly Whether the block is read-only.
 * @param {() => void} options.onRemove Function to call when the block itself is to be removed
 * with one of the keys below.
 * @param {string[]} [options.removeKeys] Keys that remove the block. Default: Backspace.
 */
export const handleComponentBlockKeyDown = (
  event,
  { wrapper, readonly, onRemove, removeKeys = ['Backspace'] },
) => {
  const { target } = /** @type {KeyboardEvent & { target: HTMLElement }} */ (event);

  // A nested rich text editor handles its own keys, so leave the event alone when it comes from
  // one: cancelling it would block typing there. The outer editor ignores the event once it
  // bubbles up, as Lexical marks it as handled by the nested one
  if (target.closest('[contenteditable]') !== wrapper) {
    return;
  }

  // Nothing in the outer editor acts on the Escape key pressed in the block, while the entry editor
  // can be closed with it
  if (event.key === 'Escape') {
    return;
  }

  // Let the app save the entry, which the outer editor does nothing about. The Save button takes
  // the shortcut before it gets here, but with nothing to save in Editorial Workflow, a listener on
  // the window is what keeps the browser from saving the page
  if (matchesShortcuts(event, SAVE_SHORTCUT)) {
    return;
  }

  // Keep the outer editor from acting on the key, e.g. selecting all of its content with Ctrl+A
  // pressed in a `TextInput` within the block
  event.stopPropagation();

  // Keep the browser from editing the outer editor’s content, except in a text field or button,
  // and let Tab move the focus. Other shortcuts, like Ctrl+F, are the browser’s
  const isBrowserShortcut =
    (event.ctrlKey || event.metaKey) && !matchesShortcuts(event, EDITING_SHORTCUTS);

  if (!target.matches('button, input, textarea') && event.key !== 'Tab' && !isBrowserShortcut) {
    event.preventDefault();
  }

  if (target === wrapper && removeKeys.includes(event.key) && !readonly) {
    onRemove();
  }
};

/**
 * Handle a key pressed on a component that has no controls in the text and acts as a button: the
 * placeholder of a component edited in a dialog, or a pattern-based inline component. Open the
 * dialog with the Enter or Space key, like a native button, and remove the component with the
 * Backspace key. A shortcut that would act on the selection of the outer editor
 * is kept from it, while undo and redo still reach it, as the focus returns to the placeholder once
 * a change has been made in the dialog.
 * @param {KeyboardEvent} event `keydown` event.
 * @param {object} options Options.
 * @param {boolean} options.readonly Whether the component is read-only.
 * @param {() => void} options.onOpen Function to call to open the dialog.
 * @param {() => void} options.onRemove Function to call to remove the component.
 * @param {string[]} [options.removeKeys] Keys that remove the component.
 */
export const handleComponentPlaceholderKeyDown = (
  event,
  { readonly, onOpen, onRemove, removeKeys = ['Backspace'] },
) => {
  if (matchesShortcuts(event, SELECTION_SHORTCUTS)) {
    event.preventDefault();
    event.stopPropagation();

    return;
  }

  // The rich text editor would otherwise act on these keys too, e.g. insert a paragraph with Enter
  // or delete the character before its caret with Backspace
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    event.stopPropagation();
    onOpen();
  }

  if (removeKeys.includes(event.key)) {
    event.preventDefault();
    event.stopPropagation();

    if (!readonly) {
      onRemove();
    }
  }
};
