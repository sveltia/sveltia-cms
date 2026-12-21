import { loadModule } from '$lib/services/app/dependencies';
import { RASTER_IMAGE_CONVERSION_FORMATS } from '$lib/services/utils/media/image';

/**
 * Options for the jSquash library to encode a lossless image. The quality is the effort in this
 * case, and along with the fastest method, a 4K screenshot takes 0.2 seconds on the main thread
 * rather than 5, while the file is still smaller than PNG.
 */
const LOSSLESS_OPTIONS = { lossless: 1, quality: 75, method: 0 };
/** @type {Record<string, boolean>} */
const encodingSupportMap = {};

/**
 * Check if the browser supports `canvas.convertToBlob()` encoding for the given format. Safari
 * doesn’t support native WebP encoding, so this returns `false` if the `format` is `webp`.
 * @param {string} format Format, like `webp`.
 * @returns {Promise<boolean>} Result.
 * @see https://bugs.webkit.org/show_bug.cgi?id=183257
 */
export const checkIfEncodingIsSupported = async (format) => {
  if (format in encodingSupportMap) {
    return encodingSupportMap[format];
  }

  const type = `image/${format}`;
  const canvas = new OffscreenCanvas(1, 1);
  // Need this for Chrome for some reason
  // eslint-disable-next-line no-unused-vars
  const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const blob = await canvas.convertToBlob({ type });
  const result = blob.type === type;

  encodingSupportMap[format] = result;

  return result;
};

/**
 * Check whether the image drawn on the given canvas has any pixel that isn’t fully opaque.
 * @param {OffscreenCanvas} canvas Canvas.
 * @returns {boolean} Result.
 */
const hasTransparency = (canvas) => {
  const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);

  // Every fourth byte is the alpha channel of a pixel
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] < 255) {
      return true;
    }
  }

  return false;
};

/**
 * Export Canvas data as an image blob. If the browser doesn’t support native encoding for the given
 * format (e.g. WebP on Safari), use the jSquash library as fallback, or a format the browser does
 * encode if `nativeOnly` is set.
 * @param {OffscreenCanvas} canvas Canvas to be exported.
 * @param {object} [options] Options.
 * @param {string} [options.format] Format, like `webp`.
 * @param {number} [options.quality] Image quality between 0 and 100. Ignored if `lossless` is set.
 * @param {boolean} [options.lossless] Whether to keep every pixel as is in a WebP image, which also
 * makes a flat image like a QR code smaller. Browsers do so with the highest quality, while the
 * library has an option for it.
 * @param {boolean} [options.nativeOnly] Whether to use JPEG, or PNG for an image with transparency,
 * rather than load an encoder for a format the browser can’t encode. Encoding with the library
 * takes a while on the main thread, which is fine for a file the user is uploading, but not for
 * every thumbnail in a folder.
 * @returns {Promise<Blob>} Image blob.
 * @see https://github.com/jamsinclair/jSquash
 */
export const exportCanvasAsBlob = async (
  canvas,
  { format = 'webp', quality: lossyQuality = 85, lossless = false, nativeOnly = false } = {},
) => {
  const quality = lossless ? 100 : lossyQuality;
  const type = `image/${format}`;
  const supported = await checkIfEncodingIsSupported(format);

  if (!supported && nativeOnly) {
    return canvas.convertToBlob({
      // JPEG has no transparency, which would come out black
      type: hasTransparency(canvas) ? 'image/png' : 'image/jpeg',
      quality: quality / 100,
    });
  }

  if (!supported && /** @type {string[]} */ (RASTER_IMAGE_CONVERSION_FORMATS).includes(format)) {
    const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);

    try {
      /** @type {import('@jsquash/webp').encode} */
      const encode = (await loadModule(`@jsquash/${format}`, 'encode.js?module')).default;
      const buffer = await encode(imageData, lossless ? LOSSLESS_OPTIONS : { quality });

      return new Blob([buffer], { type });
    } catch {
      //
    }
  }

  return canvas.convertToBlob({ type, quality: quality / 100 });
};

/**
 * Export Canvas data as an image blob, like {@link exportCanvasAsBlob}, but only in the given
 * format. A browser falls back to PNG for a format it can’t encode, like WebP in Safari, which
 * takes a library that may fail to load.
 * @param {OffscreenCanvas} canvas Canvas to be exported.
 * @param {object} options Options.
 * @param {string} options.format Format, like `webp`.
 * @param {number} [options.quality] Image quality between 0 and 100. Ignored if `lossless` is set.
 * @param {boolean} [options.lossless] Whether to keep every pixel as is in a WebP image.
 * @returns {Promise<Blob>} Image blob.
 * @throws {Error} If the image can’t be encoded in the format.
 */
export const exportCanvasAsFormat = async (canvas, options) => {
  const { format } = options;
  const blob = await exportCanvasAsBlob(canvas, options);

  if (blob.type !== `image/${format}`) {
    throw new Error(`Failed to encode the image as ${format}`);
  }

  return blob;
};
