/**
 * Rotation math shared by the image editor, which is in the `image-tools` chunk, and the focal
 * point, which the main bundle needs.
 */

/**
 * @import { Point } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Get the sine and cosine of an angle, which are exact for a right angle, unlike those of the
 * `Math` functions, so that an upright image stays aligned to the pixel grid.
 * @param {number} angle Angle in degrees.
 * @returns {{ sin: number, cos: number }} Sine and cosine.
 */
export const getTrigonometry = (angle) => {
  const radians = (angle * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);

  // Adding zero turns a negative zero into a positive one
  return angle % 90 === 0 ? { sin: Math.round(sin) + 0, cos: Math.round(cos) + 0 } : { sin, cos };
};

/**
 * Rotate a point around the origin.
 * @param {Point} point Point.
 * @param {number} angle Angle in degrees, clockwise.
 * @returns {Point} Rotated point.
 */
export const rotatePoint = ({ x, y }, angle) => {
  const { sin, cos } = getTrigonometry(angle);

  return { x: x * cos - y * sin, y: x * sin + y * cos };
};
