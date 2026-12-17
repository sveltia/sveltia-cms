import { loadChunk } from '$lib/services/app/dependencies';
import { getTimestampFileName } from '$lib/services/utils/file';
import { exportCanvasAsFormat } from '$lib/services/utils/media/image/encode';

/**
 * Format of a QR code image.
 * @typedef {'svg' | 'png' | 'webp'} QRCodeFormat
 */

/**
 * Why a QR code couldn’t be generated: `too_long` if the text doesn’t fit in a QR code, or
 * `failed` for anything else, e.g. the library couldn’t be loaded.
 * @typedef {'too_long' | 'failed'} QRCodeError
 */

/**
 * @typedef {{ file: File, error?: undefined } | { file?: undefined, error: QRCodeError }}
 * QRCodeResult
 */

/**
 * Formats a QR code can be saved in. The first one is the default.
 * @type {QRCodeFormat[]}
 */
export const QR_CODE_FORMATS = ['svg', 'png', 'webp'];

/**
 * Options for the library. The width, in pixels, is large enough for print, and gives an SVG image
 * an intrinsic size. The margin is the quiet zone of 4 modules that the QR code standard requires.
 */
const OPTIONS = { width: 1024, margin: 4, errorCorrectionLevel: 'M' };

/**
 * Draw a QR code as a raster image.
 * @param {(canvas: OffscreenCanvas, text: string, options: object) => Promise<void>} toCanvas
 * Library function.
 * @param {string} text Text.
 * @param {Exclude<QRCodeFormat, 'svg'>} format Image format.
 * @returns {Promise<Blob>} Image.
 * @throws {Error} If the image can’t be encoded in the format.
 */
const createRasterImage = async (toCanvas, text, format) => {
  // The library resizes the canvas
  const canvas = new OffscreenCanvas(OPTIONS.width, OPTIONS.width);

  await toCanvas(canvas, text, OPTIONS);

  return exportCanvasAsFormat(canvas, { format, lossless: true });
};

/**
 * Generate a QR code image. The library is only loaded at this point, as few users need it.
 * @param {object} args Arguments.
 * @param {string} args.text Text or URL to be encoded.
 * @param {QRCodeFormat} args.format Image format.
 * @returns {Promise<QRCodeResult>} Image file, or why it couldn’t be generated.
 */
export const createQRCode = async ({ text, format }) => {
  try {
    const { toCanvas, toString } = await loadChunk('qrcode');

    const blob =
      format === 'svg'
        ? new Blob([await toString(text, { ...OPTIONS, type: 'svg' })], { type: 'image/svg+xml' })
        : await createRasterImage(toCanvas, text, format);

    const name = `qr-code-${getTimestampFileName(format)}`;

    return { file: new File([blob], name, { type: blob.type }) };
  } catch (ex) {
    // The library has no error code
    if (ex instanceof Error && ex.message.includes('too big')) {
      return { error: 'too_long' };
    }

    // eslint-disable-next-line no-console
    console.error(ex);

    return { error: 'failed' };
  }
};
