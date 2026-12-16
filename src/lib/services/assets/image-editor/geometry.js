/**
 * Geometry of the image editor. A crop is always an upright rectangle on the screen, while the
 * image can be rotated below it. Every rectangle is given by its center and size rather than its
 * edges, as a rotation is done around the center of the image, which is the origin. All lengths are
 * in pixels of the original image.
 */

/**
 * @import { MediaDimensions } from '$lib/types/private';
 */

/**
 * Point, or a distance on both axes.
 * @typedef {{ x: number, y: number }} Point
 */

/**
 * Rectangle given by its center and size.
 * @typedef {Point & MediaDimensions} Rect
 */

/**
 * Part of the original image: an upright rectangle over the image rotated by the given angle, in
 * degrees, with the center of the image as the origin.
 * @typedef {Rect & { angle: number }} ImageRegion
 */

/**
 * What has been done to an image: the size of the original, and the region of it that’s been kept.
 * @typedef {{ size: MediaDimensions, region: ImageRegion }} ImageEdit
 */

/**
 * Tolerance for the rounding errors of the trigonometric functions, in pixels.
 */
const EPSILON = 1e-6;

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
 * Normalize an angle to a value greater than -180 and up to 180 degrees.
 * @param {number} angle Angle in degrees.
 * @returns {number} Normalized angle.
 */
export const normalizeAngle = (angle) => {
  // Leave an angle in the range as it is, as the calculation would add a rounding error to it
  if (angle > -180 && angle <= 180) {
    return angle;
  }

  const positive = ((angle % 360) + 360) % 360;

  return positive > 180 ? positive - 360 : positive;
};

/**
 * Round an angle set by dragging: to a tenth of a degree, to the closest right angle if it’s about
 * that, or to 15 degrees on request.
 * @param {number} angle Angle in degrees.
 * @param {boolean} [coarse] Whether to round it to 15 degrees.
 * @returns {number} Rounded angle.
 */
export const snapAngle = (angle, coarse = false) => {
  if (coarse) {
    return normalizeAngle(Math.round(angle / 15) * 15);
  }

  const normalizedAngle = normalizeAngle(angle);
  const rightAngle = Math.round(normalizedAngle / 90) * 90;

  return normalizeAngle(
    Math.abs(normalizedAngle - rightAngle) < 1 ? rightAngle : Math.round(normalizedAngle * 10) / 10,
  );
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

/**
 * Get the size of the upright box around a rotated rectangle.
 * @param {MediaDimensions} size Size of the rectangle.
 * @param {number} angle Angle in degrees.
 * @returns {MediaDimensions} Size of the box.
 */
export const getBounds = ({ width, height }, angle) => {
  const { sin, cos } = getTrigonometry(angle);

  return {
    width: width * Math.abs(cos) + height * Math.abs(sin),
    height: width * Math.abs(sin) + height * Math.abs(cos),
  };
};

/**
 * Limit a number to a range around zero.
 * @param {number} value Number.
 * @param {number} limit Largest absolute value. Anything below zero is taken as zero.
 * @returns {number} Limited number.
 */
export const clampAround = (value, limit) => {
  const max = Math.max(limit, 0);

  return Math.min(Math.max(value, -max), max);
};

/**
 * Get the size of the largest upright rectangle that fits in a rotated one, by area.
 * @param {MediaDimensions} base Size of the rotated rectangle.
 * @param {number} angle Angle in degrees.
 * @returns {MediaDimensions} Size of the rectangle.
 * @see https://stackoverflow.com/q/16702966
 */
const getLargestUprightSize = ({ width, height }, angle) => {
  const trigonometry = getTrigonometry(angle);
  const sin = Math.abs(trigonometry.sin);
  const cos = Math.abs(trigonometry.cos);
  const isWide = width >= height;
  const longSide = Math.max(width, height);
  const shortSide = Math.min(width, height);

  // Two corners touch the long sides, with the other two on the line halfway between them
  if (shortSide <= 2 * sin * cos * longSide || Math.abs(sin - cos) < EPSILON) {
    const half = shortSide / 2;

    return isWide
      ? { width: half / sin, height: half / cos }
      : { width: half / cos, height: half / sin };
  }

  // All the corners touch a side each
  const cosOfDouble = cos * cos - sin * sin;

  return {
    width: (width * cos - height * sin) / cosOfDouble,
    height: (height * cos - width * sin) / cosOfDouble,
  };
};

/**
 * Get the largest crop that fits in the rotated image, at its center.
 * @param {object} args Arguments.
 * @param {MediaDimensions} args.base Size of the image.
 * @param {number} args.angle Angle of the image in degrees.
 * @param {number} [args.ratio] Aspect ratio of the crop. Default: any.
 * @returns {Rect} Crop.
 */
export const getLargestCrop = ({ base, angle, ratio }) => {
  if (ratio === undefined) {
    return { x: 0, y: 0, ...getLargestUprightSize(base, angle) };
  }

  const bounds = getBounds({ width: ratio, height: 1 }, angle);
  const height = Math.min(base.width / bounds.width, base.height / bounds.height);

  return { x: 0, y: 0, width: height * ratio, height };
};

/**
 * Move a crop by the shortest way, and scale it down if it’s too large, so that it fits in the
 * rotated image.
 * @param {object} args Arguments.
 * @param {MediaDimensions} args.base Size of the image.
 * @param {number} args.angle Angle of the image in degrees.
 * @param {Rect} args.crop Crop.
 * @returns {Rect} Crop within the image.
 */
export const placeCrop = ({ base, angle, crop }) => {
  // The box around the crop seen from the image, which is turned the other way
  const bounds = getBounds(crop, angle);
  const scale = Math.min(1, base.width / bounds.width, base.height / bounds.height);
  const center = rotatePoint(crop, -angle);

  return {
    ...rotatePoint(
      {
        x: clampAround(center.x, (base.width - bounds.width * scale) / 2),
        y: clampAround(center.y, (base.height - bounds.height * scale) / 2),
      },
      angle,
    ),
    width: crop.width * scale,
    height: crop.height * scale,
  };
};

/**
 * Change a crop as far as it stays in the rotated image.
 * @param {object} args Arguments.
 * @param {MediaDimensions} args.base Size of the image.
 * @param {number} args.angle Angle of the image in degrees.
 * @param {Rect} args.from Current crop, which is in the image.
 * @param {Rect} args.to Requested crop.
 * @returns {Rect} The requested crop, or the last one on the way there that’s in the image.
 */
export const limitCrop = ({ base, angle, from, to }) => {
  /**
   * Get the corners of a crop, seen from the image.
   * @param {Rect} crop Crop.
   * @returns {Point[]} Corners.
   */
  const getCorners = ({ x, y, width, height }) =>
    [-0.5, 0.5].flatMap((h) =>
      [-0.5, 0.5].map((v) => rotatePoint({ x: x + width * h, y: y + height * v }, -angle)),
    );

  const starts = getCorners(from);
  const limits = { x: base.width / 2, y: base.height / 2 };

  // Each corner goes straight to its destination, so the first to reach an edge sets the limit
  const progress = getCorners(to).flatMap((end, index) =>
    /** @type {('x' | 'y')[]} */ (['x', 'y']).map((axis) => {
      const limit = limits[axis];

      return Math.abs(end[axis]) <= limit + EPSILON
        ? 1
        : (Math.sign(end[axis]) * limit - starts[index][axis]) / (end[axis] - starts[index][axis]);
    }),
  );

  const t = Math.max(Math.min(...progress), 0);

  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    width: from.width + (to.width - from.width) * t,
    height: from.height + (to.height - from.height) * t,
  };
};

/**
 * Resize a crop by dragging one of its edges or corners, while the opposite one stays.
 * @param {object} args Arguments.
 * @param {MediaDimensions} args.base Size of the image.
 * @param {number} args.angle Angle of the image in degrees.
 * @param {Rect} args.crop Crop the drag started with.
 * @param {Point} args.direction Edge or corner being dragged: `-1` for the left or top, `1` for the
 * right or bottom, and `0` for neither.
 * @param {Point} args.delta Distance it’s been dragged.
 * @param {number} args.minSize Smallest width and height.
 * @param {number} [args.ratio] Aspect ratio to be kept. The ratio of the crop itself may be a bit
 * off, as its size is rounded.
 * @returns {Rect} Crop within the image.
 */
export const resizeCrop = ({ base, angle, crop, direction, delta, minSize, ratio }) => {
  // A crop that’s smaller already can stay as it is
  const minWidth = Math.min(minSize, crop.width);
  const minHeight = Math.min(minSize, crop.height);
  let width = Math.max(crop.width + direction.x * delta.x, minWidth);
  let height = Math.max(crop.height + direction.y * delta.y, minHeight);

  /**
   * Get the crop of the given size that keeps the opposite edge or corner in place.
   * @param {MediaDimensions} size Size.
   * @returns {Rect} Crop.
   */
  const getCrop = (size) => ({
    x: crop.x + (direction.x * (size.width - crop.width)) / 2,
    y: crop.y + (direction.y * (size.height - crop.height)) / 2,
    ...size,
  });

  if (ratio !== undefined) {
    const scale = Math.max(
      direction.x ? width / crop.width : 0,
      direction.y ? height / crop.height : 0,
      minWidth / crop.width,
      minHeight / crop.height,
    );

    height = crop.height * scale;
    width = height * ratio;

    return limitCrop({ base, angle, from: crop, to: getCrop({ width, height }) });
  }

  // One after the other, so a corner that has reached an edge of the image can still slide along it
  const widened = limitCrop({
    base,
    angle,
    from: crop,
    to: getCrop({ width, height: crop.height }),
  });

  return limitCrop({
    base,
    angle,
    from: widened,
    to: getCrop({ width: widened.width, height }),
  });
};

/**
 * Align the edges of a crop to the pixel grid, if the image is upright, so that its pixels are
 * copied as they are.
 * @param {object} args Arguments.
 * @param {MediaDimensions} args.base Size of the image.
 * @param {number} args.angle Angle of the image in degrees.
 * @param {Rect} args.crop Crop within the image.
 * @returns {Rect} Aligned crop.
 */
export const alignCrop = ({ base, angle, crop }) => {
  if (angle % 90 !== 0) {
    return crop;
  }

  const bounds = getBounds(base, angle);

  /**
   * Align a side of the crop.
   * @param {number} center Center of the side.
   * @param {number} length Length of the side.
   * @param {number} limit Length of the same side of the image.
   * @returns {[center: number, length: number]} Aligned center and length.
   */
  const alignSide = (center, length, limit) => {
    const newLength = Math.min(Math.max(Math.round(length), 1), limit);
    const start = Math.round(center - length / 2 + limit / 2);
    const newStart = Math.min(Math.max(start, 0), limit - newLength);

    return [newStart + newLength / 2 - limit / 2, newLength];
  };

  const [x, width] = alignSide(crop.x, crop.width, bounds.width);
  const [y, height] = alignSide(crop.y, crop.height, bounds.height);

  return { x, y, width, height };
};

/**
 * Check if two crops are the same, give or take a pixel.
 * @param {Rect} a Crop.
 * @param {Rect} b Another crop.
 * @returns {boolean} Result.
 */
export const isSameCrop = (a, b) =>
  /** @type {(keyof Rect)[]} */ (['x', 'y', 'width', 'height']).every(
    (key) => Math.abs(a[key] - b[key]) < 1,
  );

/**
 * Crop a region of the original image further.
 * @param {ImageRegion} base Region shown in the editor.
 * @param {{ angle: number, crop: Rect }} edit Angle that region is rotated by, and the crop over
 * it.
 * @returns {ImageRegion} New region of the original image.
 */
export const cropRegion = (base, { angle, crop }) => {
  const center = rotatePoint(base, angle);

  return {
    x: center.x + crop.x,
    y: center.y + crop.y,
    width: crop.width,
    height: crop.height,
    angle: normalizeAngle(base.angle + angle),
  };
};
