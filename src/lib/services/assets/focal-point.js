import { isObject } from '@sveltia/utils/object';

/**
 * @import { AssetFocalPoint } from '$lib/types/private';
 */

/**
 * Focal point of an image that has none set: the center.
 * @type {AssetFocalPoint}
 */
export const CENTER_FOCAL_POINT = { x: 50, y: 50 };

/**
 * Round the given focal point to one decimal place and keep it within the image, so a point set by
 * a click or a key is stored the same way.
 * @param {AssetFocalPoint} focus Focal point.
 * @returns {AssetFocalPoint} Focal point.
 */
export const normalizeFocalPoint = ({ x, y }) => {
  /**
   * Round and clamp a position.
   * @param {number} value Position.
   * @returns {number} Position, from 0 to 100.
   */
  const fit = (value) => Math.min(100, Math.max(0, Math.round(value * 10) / 10));

  return { x: fit(x), y: fit(y) };
};

/**
 * Check whether the given focal point is the center of the image, which is where it is when none
 * is set.
 * @param {AssetFocalPoint} focus Focal point.
 * @returns {boolean} Result.
 */
export const isCenterFocalPoint = ({ x, y }) =>
  x === CENTER_FOCAL_POINT.x && y === CENTER_FOCAL_POINT.y;

/**
 * Get the given focal point as it’s stored: nothing for the center, which is where the point is
 * when none is set.
 * @param {AssetFocalPoint | undefined} focus Focal point.
 * @returns {AssetFocalPoint | undefined} Focal point, or `undefined` for none or the center.
 */
export const getStoredFocalPoint = (focus) =>
  focus && !isCenterFocalPoint(focus) ? focus : undefined;

/**
 * Get the given value if it’s a focal point: an object with an `x` and a `y` position, numbers from
 * 0 to 100.
 * @param {unknown} value Value.
 * @returns {AssetFocalPoint | undefined} Focal point, or `undefined` if the value isn’t one.
 */
export const parseFocalPoint = (value) => {
  if (!isObject(value)) {
    return undefined;
  }

  const { x, y } = /** @type {Record<string, unknown>} */ (value);

  /**
   * Check whether the given value is a position within the image.
   * @param {unknown} position Value.
   * @returns {position is number} Result.
   */
  const isPosition = (position) =>
    typeof position === 'number' && Number.isFinite(position) && position >= 0 && position <= 100;

  return isPosition(x) && isPosition(y) ? { x, y } : undefined;
};

/**
 * Get the focal point at the given position on the image, e.g. where the user clicks.
 * @param {object} args Arguments.
 * @param {number} args.clientX Horizontal position in the viewport.
 * @param {number} args.clientY Vertical position in the viewport.
 * @param {Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>} args.rect Box of the image in the
 * viewport.
 * @returns {AssetFocalPoint | undefined} Focal point, kept within the image, or `undefined` if the
 * image has no size yet, e.g. while it’s loading.
 */
export const getFocalPointAt = ({ clientX, clientY, rect: { left, top, width, height } }) =>
  width && height
    ? normalizeFocalPoint({
        x: ((clientX - left) / width) * 100,
        y: ((clientY - top) / height) * 100,
      })
    : undefined;

/**
 * Distance an arrow key moves the focal point, in percent.
 */
const KEY_STEP = 1;
/**
 * Distance an arrow key moves the focal point with the Shift key held, in percent.
 */
const LARGE_KEY_STEP = 10;

/**
 * Get the focal point the given key moves the given point to: an arrow key moves it by 1%, or 10%
 * with the Shift key, and Home or End to the left or right edge. Other keys don’t move it, nor do
 * keys pressed with the Ctrl, Alt or Meta key, which are left to browser and system shortcuts.
 * @param {AssetFocalPoint | undefined} focus Current focal point, or `undefined` for the center.
 * @param {object} args Arguments.
 * @param {string} args.key Key, as in `KeyboardEvent.key`.
 * @param {boolean} [args.shiftKey] Whether the Shift key is held.
 * @param {boolean} [args.ctrlKey] Whether the Ctrl key is held.
 * @param {boolean} [args.altKey] Whether the Alt key is held.
 * @param {boolean} [args.metaKey] Whether the Meta key is held.
 * @returns {AssetFocalPoint | undefined} New focal point, or `undefined` if the key doesn’t move
 * it.
 */
export const moveFocalPoint = (
  focus,
  { key, shiftKey = false, ctrlKey = false, altKey = false, metaKey = false },
) => {
  if (ctrlKey || altKey || metaKey) {
    return undefined;
  }

  const { x, y } = focus ?? CENTER_FOCAL_POINT;
  const step = shiftKey ? LARGE_KEY_STEP : KEY_STEP;

  /** @type {Record<string, AssetFocalPoint>} */
  const moves = {
    ArrowLeft: { x: x - step, y },
    ArrowRight: { x: x + step, y },
    ArrowUp: { x, y: y - step },
    ArrowDown: { x, y: y + step },
    Home: { x: 0, y },
    End: { x: 100, y },
  };

  return key in moves ? normalizeFocalPoint(moves[key]) : undefined;
};

/**
 * Largest height the image is shown at in the focal point picker, in pixels.
 */
export const PICKER_IMAGE_MAX_HEIGHT = 240;

/**
 * Get the CSS width to show an image without a size of its own at in the focal point picker, like
 * an SVG image without the `width` and `height` attributes, which would otherwise collapse: as
 * large as the picker allows. Its height follows from its aspect ratio, so it fits a narrower
 * picker as well.
 * @param {number} ratio Aspect ratio of the image: its width divided by its height.
 * @returns {string} Width, in the units of the picker, a size container.
 */
export const getUnsizedImageWidth = (ratio) => `min(100cqi, ${PICKER_IMAGE_MAX_HEIGHT * ratio}px)`;
