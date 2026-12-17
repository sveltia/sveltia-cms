import { isAcceptedFile } from '$lib/services/integrations/media-libraries/default';
import { EDITED_IMAGE_QUALITY } from '$lib/services/utils/media/image';
import { transformImage } from '$lib/services/utils/media/image/transform';
import mime from '$lib/services/utils/mime';

/**
 * File format of a generated image.
 * @typedef {'webp' | 'png' | 'jpeg'} GeneratedImageFormat
 */

/**
 * Formats a generated image can be saved in, in order of preference: WebP is small, and JPEG has no
 * transparency.
 * @type {GeneratedImageFormat[]}
 */
const FORMATS = ['webp', 'png', 'jpeg'];

/**
 * Get the formats a generated image can be saved in. An image in any other format would be rejected
 * once inserted into the field, after the user has paid for it.
 * @param {string | undefined} accept File types accepted by the field. Any if it’s `undefined`.
 * @returns {GeneratedImageFormat[]} Formats, or all of them if the field accepts none. The first
 * one is the default.
 */
export const getAcceptedFormats = (accept) => {
  const accepted = FORMATS.filter((format) =>
    isAcceptedFile({ name: `image.${format}`, type: `image/${format}` }, accept),
  );

  return accepted.length ? accepted : FORMATS;
};

/**
 * Convert a generated image to the given format, unless it’s already in that format. The service
 * may not let the CMS pick one.
 * @param {File} file Image.
 * @param {GeneratedImageFormat} format Format.
 * @returns {Promise<File>} Converted image, or the original one if it can’t be converted.
 */
export const convertToFormat = async (file, format) => {
  if (file.type === `image/${format}`) {
    return file;
  }

  try {
    const blob = await transformImage(file, { format, quality: EDITED_IMAGE_QUALITY });
    const { type } = blob;

    // A browser falls back to PNG if it can’t encode the image, which may be much larger and not
    // accepted by the field
    if (type !== `image/${format}`) {
      return file;
    }

    return new File([blob], file.name.replace(/[^.]+$/, `${mime.getExtension(type)}`), { type });
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return file;
  }
};
