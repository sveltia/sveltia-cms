/**
 * Check whether the focus is moving out of a List field’s editor for good, as opposed to moving
 * within it or into a menu, dialog or picker opened from it. Sveltia UI renders those in `<dialog>`
 * elements placed outside the editor. When in doubt, the answer is no: the items are sorted on save
 * anyway.
 * @param {FocusEvent} event `focusout` event handled by the editor’s root element.
 * @returns {boolean} Result.
 */
export const isFocusLeaving = ({ currentTarget, relatedTarget }) => {
  const root = /** @type {Element} */ (currentTarget);

  // There’s no target when the window loses the focus, a popup is being opened, the focused element
  // is removed, or something that can’t take the focus is clicked
  if (!relatedTarget) {
    return false;
  }

  const target = /** @type {Element} */ (relatedTarget);

  // An ancestor gets the focus when a browser like Safari doesn’t focus a clicked button
  if (root.contains(target) || target.contains(root)) {
    return false;
  }

  // An editor pane is a `<dialog>` as well, which is only an overlay in the preview fullscreen mode
  const overlay = target.closest('dialog:not(.pane-wrapper), [popover]');

  // The editor itself can be in a dialog
  return !overlay || overlay.contains(root);
};
