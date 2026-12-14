/**
 * Helpers for the events the rich text editor of a field handles, rather than an editor nested in
 * one of its components, or the browser: pasting and dropping images.
 */

/**
 * Move the caret of the `<textarea>` of the plain text mode to the point where something has been
 * dropped, as the browser doesn’t when the drop is handled by the application. Without browser
 * support for `caretPositionFromPoint()`, the caret stays where it was.
 * @param {HTMLTextAreaElement} textArea `<textarea>` element.
 * @param {DragEvent} event `drop` event.
 */
export const moveCaretToDropPoint = (textArea, { clientX, clientY }) => {
  const position = document.caretPositionFromPoint?.(clientX, clientY);

  if (position?.offsetNode === textArea) {
    textArea.setSelectionRange(position.offset, position.offset);
  }
};

/**
 * Check whether the given event target is the rich text editor or the `<textarea>` of the plain
 * text mode of the editor rendered in the given wrapper, rather than those of an editor nested in
 * one of its components, which handles its own events, or of a field within a component.
 * @param {EventTarget | null} target Event target.
 * @param {HTMLElement | undefined} wrapper Element wrapping the editor.
 * @returns {boolean} Result.
 */
export const isEditorTarget = (target, wrapper) => {
  if (!(target instanceof Element) || !wrapper) {
    return false;
  }

  // The nearest editable host of text in the rich text editor, including a table cell, is the
  // editor root, while a component within it isn’t editable as a whole. The `<textarea>` of the
  // plain text mode is the editor’s own, not one of a field within a component
  const editable =
    target instanceof HTMLTextAreaElement ? target : target.closest('[contenteditable]');

  return (
    !!editable?.matches('.text-editor > .lexical-root, .text-editor > .text-area > textarea') &&
    editable.closest('.text-editor')?.parentElement === wrapper
  );
};

/**
 * @typedef {object} ImageEventOptions
 * @property {HTMLElement | undefined} wrapper Element wrapping the field’s editor.
 * @property {boolean} canInsert Whether images can be inserted: the field is editable, and has an
 * image component. Lexical applies an update even while the editor isn’t editable, so a read-only
 * field must not take any.
 * @property {boolean} [markdownSource] Whether the plain text mode shows Markdown, into which
 * images can be inserted, rather than HTML. Only used by {@link prepareImageInsertion}.
 */

/**
 * Check whether files dropped onto the given event target can be inserted: the target is the
 * `<textarea>` of the plain text mode of the field’s editor, which only accepts dropped text by
 * default, and images can be inserted.
 * @param {DragEvent} event `dragover` or `drop` event.
 * @param {ImageEventOptions} options Options.
 * @returns {boolean} Result.
 */
export const acceptsDroppedFiles = ({ target, dataTransfer }, { wrapper, canInsert }) =>
  canInsert &&
  target instanceof HTMLTextAreaElement &&
  isEditorTarget(target, wrapper) &&
  !!dataTransfer?.types.includes('Files');

/**
 * Decide whether the field’s editor inserts the images of a `paste` or `drop` event, before they’re
 * read, as the default action can only be prevented right away. An editor nested in a component
 * handles its own events, after this one when they’re captured, so they’re left alone. In the plain
 * text mode, the `<textarea>` would insert nothing, or just the URL of a dropped image, so its
 * default action is prevented, and the caret moves to where an image is dropped. Anything else is
 * left to the `<textarea>`, except a dropped file, which the browser would open, leaving the CMS.
 * HTML source takes no images, as their Markdown doesn’t belong there.
 * @template {ClipboardEvent | DragEvent} E
 * @param {E} event `paste` or `drop` event.
 * @param {ImageEventOptions & { hasImages: (event: E) => boolean }} options Options. `hasImages`
 * checks whether the event has any image, without reading it.
 * @returns {boolean} Whether to read the images from the event and insert them.
 */
export const prepareImageInsertion = (
  event,
  { wrapper, canInsert, markdownSource = true, hasImages },
) => {
  const { target } = event;

  if (!canInsert || !isEditorTarget(target, wrapper)) {
    return false;
  }

  // The rich text editor handles the event, and the images are inserted along with it
  if (!(target instanceof HTMLTextAreaElement)) {
    return true;
  }

  const dropEvent = event.type === 'drop' ? /** @type {DragEvent} */ (event) : undefined;

  if (dropEvent && acceptsDroppedFiles(dropEvent, { wrapper, canInsert })) {
    event.preventDefault();
  }

  if (!markdownSource || !hasImages(event)) {
    return false;
  }

  event.preventDefault();

  if (dropEvent) {
    moveCaretToDropPoint(target, dropEvent);
  }

  return true;
};
