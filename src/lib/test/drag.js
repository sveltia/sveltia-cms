/**
 * Drag an element onto another with the mouse, the way a browser does with HTML drag and drop,
 * which a test can’t do with the pointer: the source gets `dragstart`, the target `dragover` and
 * `drop` at a spot near its top or bottom edge, and the source `dragend`.
 * @param {Element} source Element to drag.
 * @param {Element} target Element to drop it on.
 * @param {object} [options] Options.
 * @param {'before' | 'after'} [options.position] Whether to drop it near the top of the target,
 * to place it before, or near the bottom, to place it after. The target’s own row is used for an
 * item of a tree, which also holds its children.
 */
export const dragOnto = (source, target, { position = 'before' } = {}) => {
  const dataTransfer = new DataTransfer();
  const rect = (target.querySelector(':scope > .row') ?? target).getBoundingClientRect();
  const clientY = position === 'before' ? rect.top + 2 : rect.bottom - 2;
  const init = { bubbles: true, cancelable: true, dataTransfer, clientY };

  source.dispatchEvent(new DragEvent('dragstart', init));
  target.dispatchEvent(new DragEvent('dragover', init));
  target.dispatchEvent(new DragEvent('drop', init));
  source.dispatchEvent(new DragEvent('dragend', init));
};
