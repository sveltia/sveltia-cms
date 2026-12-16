import { matchesShortcuts } from '@sveltia/utils/events';

/**
 * Attachment that clicks the given button with the Escape key, unless something else has a use for
 * the key. Anything that does, such as an open popup, a list of suggestions or a text field being
 * edited inline, gets it first and uses it up with `preventDefault()` or `stopPropagation()`, so it
 * doesn’t have to tell the button.
 *
 * That’s why the event is handled last, as it reaches the `window`, unlike the `keyShortcuts` prop
 * of the Sveltia UI `Button`, which takes the key before anything else.
 * @param {HTMLElement} button Button, e.g. the Back button of the entry editor.
 * @returns {() => void} Cleanup function.
 */
export const clickWithEscape = (button) => {
  /**
   * Click the button.
   * @param {KeyboardEvent} event `keydown` event.
   */
  const onKeyDown = (event) => {
    if (event.defaultPrevented || !matchesShortcuts(event, 'Escape')) {
      return;
    }

    const { top, left } = button.getBoundingClientRect();

    // Leave the key to a modal dialog or popup covering the button
    if (!document.elementsFromPoint(left + 4, top + 4).includes(button)) {
      return;
    }

    event.preventDefault();
    button.focus();
    button.click();
  };

  window.addEventListener('keydown', onKeyDown);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
  };
};
