/**
 * Directions of the arrow keys.
 * @type {Record<string, { x: number, y: number }>}
 */
const ARROW_KEY_DIRECTIONS = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/**
 * Check whether a key is pressed with the Ctrl, Alt or Meta key, which makes it a browser or system
 * shortcut.
 * @param {Partial<KeyboardEvent>} event Keyboard event.
 * @returns {boolean} Result.
 */
export const hasShortcutModifier = ({ ctrlKey, altKey, metaKey }) =>
  !!ctrlKey || !!altKey || !!metaKey;

/**
 * Get the direction of an arrow key, to move something with the keyboard.
 * @param {Partial<KeyboardEvent>} event Keyboard event.
 * @returns {{ x: number, y: number } | undefined} Direction, or `undefined` for another key or a
 * shortcut, which is left to the browser.
 */
export const getArrowKeyDirection = (event) =>
  hasShortcutModifier(event) ? undefined : ARROW_KEY_DIRECTIONS[event.key ?? ''];
