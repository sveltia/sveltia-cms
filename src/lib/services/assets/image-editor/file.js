import { getTrigonometry } from '$lib/services/assets/image-editor/geometry';
import { isAnimatedImage } from '$lib/services/utils/media/image/animation';
import { exportCanvasAsBlob } from '$lib/services/utils/media/image/encode';
import { sniffRasterImageFormat } from '$lib/services/utils/media/image/sniff';

/**
 * @import { MediaDimensions } from '$lib/types/private';
 * @import { RasterImageFormat } from '$lib/types/public';
 * @import { ImageRegion } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Formats an edited image can be saved in. Browsers don’t encode the others.
 * @type {RasterImageFormat[]}
 */
const EDITABLE_FORMATS = ['jpeg', 'png', 'webp'];
/**
 * Quality an edited JPEG or WebP image is saved with. It’s higher than the default of the image
 * transformations, as the file may be transformed afterwards.
 */
const QUALITY = 92;

/**
 * Image that has been loaded to be edited.
 * @typedef {object} EditableImage
 * @property {HTMLImageElement} element Image element, which is decoded.
 * @property {string} url Blob URL of the image, which has to be revoked once it’s done with.
 * @property {RasterImageFormat} format Format, whatever the file extension is.
 * @property {number} width Width in pixels, once the Exif orientation is applied.
 * @property {number} height Height in pixels. Same as above.
 */

/**
 * Load an image to be edited.
 * @param {Blob} blob File.
 * @returns {Promise<EditableImage>} Image.
 * @throws {Error} If the image can’t be edited: the file is corrupt, its content is in another
 * format than the file extension says, or it’s animated, as only the first frame would be saved.
 */
export const loadEditableImage = async (blob) => {
  const format = await sniffRasterImageFormat(blob);

  if (!format || !EDITABLE_FORMATS.includes(format) || (await isAnimatedImage(blob, format))) {
    throw new Error('Unsupported image');
  }

  const url = URL.createObjectURL(blob);
  const element = new Image();

  element.src = url;

  try {
    await element.decode();
  } catch (ex) {
    URL.revokeObjectURL(url);

    throw ex;
  }

  return { element, url, format, width: element.naturalWidth, height: element.naturalHeight };
};

/**
 * Draw a region of an image as a new file in the same format.
 * @param {object} args Arguments.
 * @param {EditableImage} args.image Image.
 * @param {ImageRegion} args.region Region of the image.
 * @param {MediaDimensions} args.size Size of the new image.
 * @param {string} args.name File name.
 * @returns {Promise<File>} File.
 * @throws {Error} If the image can’t be encoded.
 */
export const renderEditedImage = async ({ image, region, size, name }) => {
  const { element, format } = image;
  const { width, height } = size;
  const canvas = new OffscreenCanvas(width, height);
  const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const { sin, cos } = getTrigonometry(region.angle);

  context.imageSmoothingQuality = 'high';
  context.translate(width / 2, height / 2);
  context.scale(width / region.width, height / region.height);
  context.translate(-region.x, -region.y);
  context.transform(cos, sin, -sin, cos, 0, 0);
  context.drawImage(element, -image.width / 2, -image.height / 2, image.width, image.height);

  const blob = await exportCanvasAsBlob(canvas, { format, quality: QUALITY });
  const type = `image/${format}`;

  // A browser falls back to PNG for a format it can’t encode, like WebP in Safari, which takes a
  // library that may fail to load
  if (blob.type !== type) {
    throw new Error(`Failed to encode the image as ${format}`);
  }

  return new File([blob], name, { type });
};
