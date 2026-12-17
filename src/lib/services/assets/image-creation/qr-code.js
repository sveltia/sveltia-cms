import { loadChunk } from '$lib/services/app/dependencies';
import { getTimestampFileName } from '$lib/services/utils/file';

/**
 * Format of a QR code image.
 * @typedef {'svg' | 'png'} QRCodeFormat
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
export const QR_CODE_FORMATS = ['svg', 'png'];

/**
 * Options for the library. The width, in pixels, is large enough for print, and gives an SVG image
 * an intrinsic size. The margin is the quiet zone of 4 modules that the QR code standard requires.
 */
const OPTIONS = { width: 1024, margin: 4, errorCorrectionLevel: 'M' };

/**
 * Draw a QR code as a PNG image.
 * @param {(canvas: HTMLCanvasElement, text: string, options: object) => Promise<void>} toCanvas
 * Library function.
 * @param {string} text Text.
 * @returns {Promise<Blob>} Image.
 * @throws {Error} If the image can’t be encoded.
 */
const createPNG = async (toCanvas, text) => {
  const canvas = document.createElement('canvas');

  await toCanvas(canvas, text, OPTIONS);

  const blob = await new Promise((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });

  if (!blob) {
    throw new Error('Failed to encode the QR code');
  }

  return blob;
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
        ? new Blob([await toString(text, { ...OPTIONS, type: 'svg' })])
        : await createPNG(toCanvas, text);

    const type = format === 'svg' ? 'image/svg+xml' : 'image/png';

    return { file: new File([blob], `qr-code-${getTimestampFileName(format)}`, { type }) };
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
