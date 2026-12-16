/**
 * @import { MediaDimensions } from '$lib/types/private';
 * @import { ImageFit } from '$lib/types/public';
 */

/**
 * Fit options with which the image doesn’t take up the canvas exactly: it’s drawn at the center,
 * with the rest either cropped or left transparent.
 * @type {ImageFit[]}
 */
const CENTERED_FIT_OPTIONS = ['cover', 'crop', 'aspect-crop', 'pad'];

/**
 * Calculate the size of resized canvas.
 * @param {MediaDimensions} source Source dimensions.
 * @param {{ width?: number, height?: number, fit?: ImageFit }} [target] Target dimensions and fit
 * option. If only one of the dimensions is given, the other follows from the aspect ratio.
 * @returns {{ scale: number, width: number, height: number }} Scale the image is drawn at, and new
 * width/height of the canvas. The `squeeze` fit option has no single scale, so it’s always `1`.
 * @see https://developers.cloudflare.com/images/optimization/features/#fit
 */
export const calculateResize = (
  { width: originalWidth, height: originalHeight },
  { width, height, fit = 'scale-down' } = {},
) => {
  const original = { scale: 1, width: originalWidth, height: originalHeight };
  const targetWidth = width ?? (height ? (originalWidth * height) / originalHeight : originalWidth);

  const targetHeight =
    height ?? (width ? (originalHeight * width) / originalWidth : originalHeight);

  const target = { width: targetWidth, height: targetHeight };

  if (originalWidth === targetWidth && originalHeight === targetHeight) {
    return original;
  }

  const scales = [targetWidth / originalWidth, targetHeight / originalHeight];
  // The largest scale that shows the whole image, and the smallest one that fills the target
  const innerScale = Math.min(...scales);
  const outerScale = Math.max(...scales);

  /**
   * Get the size of the whole image at the given scale.
   * @param {number} scale Scale.
   * @returns {{ scale: number, width: number, height: number }} Scale and size.
   */
  const scaleImage = (scale) => ({
    scale,
    width: originalWidth * scale,
    height: originalHeight * scale,
  });

  switch (fit) {
    case 'contain': {
      return scaleImage(innerScale);
    }

    case 'scale-up': {
      return innerScale > 1 ? scaleImage(innerScale) : original;
    }

    case 'cover': {
      return { scale: outerScale, ...target };
    }

    case 'crop': {
      const { scale, ...size } = scaleImage(Math.min(outerScale, 1));

      return {
        scale,
        width: Math.min(size.width, targetWidth),
        height: Math.min(size.height, targetHeight),
      };
    }

    case 'aspect-crop': {
      // A smaller image has the target scaled down to it instead
      const ratio = Math.max(outerScale, 1);

      return {
        scale: Math.min(outerScale, 1),
        width: Math.round(targetWidth / ratio),
        height: Math.round(targetHeight / ratio),
      };
    }

    case 'pad': {
      return { scale: Math.min(innerScale, 1), ...target };
    }

    case 'squeeze': {
      return { scale: 1, ...target };
    }

    // `scale-down`
    default: {
      return innerScale < 1 ? scaleImage(innerScale) : original;
    }
  }
};

/**
 * Resize a Canvas based on the given dimension.
 * @param {HTMLCanvasElement | OffscreenCanvas} canvas Canvas to be resized.
 * @param {MediaDimensions} source Source dimensions.
 * @param {{ width?: number, height?: number, fit?: ImageFit }} [target] Target dimensions and fit
 * option.
 * @returns {{ scale: number, width: number, height: number }} Scale and new width/height.
 */
export const resizeCanvas = (canvas, source, target) => {
  const { scale, width, height } = calculateResize(source, target);

  // A canvas drops the fraction, so a size calculated with a rounding error, like
  // 1599.9999999999998, would be a pixel short
  canvas.width = Math.floor(width + 1e-6);
  canvas.height = Math.floor(height + 1e-6);

  return { scale, width, height };
};

/**
 * Get the area of a canvas resized with {@link resizeCanvas} to draw the image in. It’s larger than
 * the canvas where the image is cropped, and smaller where it’s padded.
 * @param {MediaDimensions} canvas Canvas, or its size.
 * @param {MediaDimensions} source Source dimensions.
 * @param {{ scale: number, fit?: ImageFit }} options Scale returned by {@link resizeCanvas}, and
 * fit option.
 * @returns {[x: number, y: number, width: number, height: number]} Area, as taken by `drawImage()`.
 */
export const getDrawArea = (canvas, source, { scale, fit = 'scale-down' }) => {
  if (!CENTERED_FIT_OPTIONS.includes(fit)) {
    return [0, 0, canvas.width, canvas.height];
  }

  const width = source.width * scale;
  const height = source.height * scale;

  return [(canvas.width - width) / 2, (canvas.height - height) / 2, width, height];
};
