/**
 * Width of the entry editor sidebar, which the user can change by dragging its edge or with the
 * keyboard. It’s in pixels, so it stays the same when the window is resized.
 */

/**
 * Width until the user changes it.
 */
export const DEFAULT_WIDTH = 320;
/**
 * Minimum width, which the panels still fit in.
 */
export const MIN_WIDTH = 240;

/**
 * Maximum width, however large the window is.
 */
const MAX_WIDTH = 800;
/**
 * Distance an arrow key moves the edge.
 */
const KEY_STEP = 10;
/**
 * Distance an arrow key moves the edge with the Shift key.
 */
const LARGE_KEY_STEP = 50;

/**
 * Get the maximum width in a window, which leaves half of it to the editor.
 * @param {number} windowWidth Window width.
 * @returns {number} Width.
 */
export const getMaxWidth = (windowWidth) =>
  Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(windowWidth / 2)));

/**
 * Keep a width within the limits.
 * @param {number} windowWidth Window width.
 * @param {number} [width] Width, e.g. the one saved, which may not be there.
 * @returns {number} Width.
 */
export const getValidWidth = (windowWidth, width = DEFAULT_WIDTH) =>
  Math.min(Math.max(Math.round(width), MIN_WIDTH), getMaxWidth(windowWidth));

/**
 * Get the new width for a key pressed on the edge, which is on the side of the editor, so moving it
 * towards the start of the line makes the sidebar wider.
 * @param {object} args Arguments.
 * @param {string} args.key Key.
 * @param {boolean} args.shiftKey Whether the Shift key is pressed.
 * @param {boolean} args.rtl Whether the layout is right-to-left.
 * @param {number} args.width Current width.
 * @returns {number | undefined} Width, which may be over the limits, or `undefined` if the key does
 * nothing.
 */
export const getWidthForKey = ({ key, shiftKey, rtl, width }) => {
  const step = shiftKey ? LARGE_KEY_STEP : KEY_STEP;

  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return Infinity;
    case rtl ? 'ArrowRight' : 'ArrowLeft':
      return width + step;
    case rtl ? 'ArrowLeft' : 'ArrowRight':
      return width - step;
    default:
      return undefined;
  }
};
