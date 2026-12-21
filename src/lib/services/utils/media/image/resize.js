/**
 * @import { MediaDimensions } from '$lib/types/private';
 * @import { ImageFit } from '$lib/types/public';
 */

/**
 * How to draw an image on a resized canvas.
 * @typedef {object} ResizeResult
 * @property {number} scale Scale the image is drawn at. The `squeeze` fit option has no single
 * scale, so it’s always `1`.
 * @property {number} width New width of the canvas.
 * @property {number} height New height of the canvas.
 * @property {[x: number, y: number, width: number, height: number]} area Area of the canvas to draw
 * the image in, as taken by `drawImage()`. It’s larger than the canvas where the image is cropped,
 * and smaller where it’s padded.
 */

/**
 * Round down a length in pixels. A length calculated with a rounding error, such as
 * 1599.9999999999998, isn’t taken for a pixel less. At least a pixel is kept, as a canvas without
 * any can’t be encoded.
 * @param {number} length Length.
 * @returns {number} Integer.
 */
const floorLength = (length) => Math.max(Math.floor(length + 1e-6), 1);

/**
 * Calculate the size of resized canvas, and where to draw the image on it.
 * @param {MediaDimensions} source Source dimensions.
 * @param {{ width?: number, height?: number, fit?: ImageFit }} [target] Target dimensions and fit
 * option. If only one of the dimensions is given, the other follows from the aspect ratio.
 * @returns {ResizeResult} Result.
 * @see https://developers.cloudflare.com/images/optimization/features/#fit
 */
export const calculateResize = (
  { width: originalWidth, height: originalHeight },
  { width, height, fit = 'scale-down' } = {},
) => {
  const targetWidth = width ?? (height ? (originalWidth * height) / originalHeight : originalWidth);

  const targetHeight =
    height ?? (width ? (originalHeight * width) / originalWidth : originalHeight);

  const scales = [targetWidth / originalWidth, targetHeight / originalHeight];
  // The largest scale that shows the whole image, and the smallest one that fills the target
  const innerScale = Math.min(...scales);
  const outerScale = Math.max(...scales);

  /**
   * Have the image take up the whole canvas.
   * @param {number} scale Scale of the image.
   * @param {number} [canvasWidth] Width of the canvas. Default: width of the scaled image.
   * @param {number} [canvasHeight] Height of the canvas. Default: height of the scaled image.
   * @returns {ResizeResult} Result.
   */
  const fill = (
    scale,
    canvasWidth = originalWidth * scale,
    canvasHeight = originalHeight * scale,
  ) => {
    const size = { width: floorLength(canvasWidth), height: floorLength(canvasHeight) };

    return { scale, ...size, area: [0, 0, size.width, size.height] };
  };

  /**
   * Draw the image at the center of the canvas, with the rest either cropped or left transparent.
   * @param {number} scale Scale of the image.
   * @param {number} canvasWidth Width of the canvas.
   * @param {number} canvasHeight Height of the canvas.
   * @returns {ResizeResult} Result.
   */
  const center = (scale, canvasWidth, canvasHeight) => {
    const size = { width: floorLength(canvasWidth), height: floorLength(canvasHeight) };
    const drawWidth = originalWidth * scale;
    const drawHeight = originalHeight * scale;

    return {
      scale,
      ...size,
      area: [(size.width - drawWidth) / 2, (size.height - drawHeight) / 2, drawWidth, drawHeight],
    };
  };

  switch (fit) {
    case 'contain': {
      return fill(innerScale);
    }

    case 'scale-up': {
      return fill(Math.max(innerScale, 1));
    }

    case 'cover': {
      return center(outerScale, targetWidth, targetHeight);
    }

    case 'crop': {
      const scale = Math.min(outerScale, 1);

      return center(
        scale,
        Math.min(originalWidth * scale, targetWidth),
        Math.min(originalHeight * scale, targetHeight),
      );
    }

    case 'aspect-crop': {
      // A smaller image has the target scaled down to it instead
      const ratio = Math.max(outerScale, 1);

      return center(
        Math.min(outerScale, 1),
        Math.round(targetWidth / ratio),
        Math.round(targetHeight / ratio),
      );
    }

    case 'pad': {
      return center(Math.min(innerScale, 1), targetWidth, targetHeight);
    }

    case 'squeeze': {
      return fill(1, targetWidth, targetHeight);
    }

    // `scale-down`
    default: {
      return fill(Math.min(innerScale, 1));
    }
  }
};

/**
 * Resize a Canvas based on the given dimension.
 * @param {HTMLCanvasElement | OffscreenCanvas} canvas Canvas to be resized.
 * @param {MediaDimensions} source Source dimensions.
 * @param {{ width?: number, height?: number, fit?: ImageFit }} [target] Target dimensions and fit
 * option.
 * @returns {ResizeResult} Scale, new width/height, and area to draw the image in.
 */
export const resizeCanvas = (canvas, source, target) => {
  const result = calculateResize(source, target);

  canvas.width = result.width;
  canvas.height = result.height;

  return result;
};
