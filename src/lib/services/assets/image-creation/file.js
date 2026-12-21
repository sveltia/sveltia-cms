import { getTimestampFileName } from '$lib/services/utils/file';
import mime from '$lib/services/utils/mime';

/**
 * Create a file from an image created in the CMS, named after the way it was created and the
 * current date and time, e.g. `photo-20260912-103000.jpg`.
 * @param {Blob} blob Image.
 * @param {string} prefix File name prefix, e.g. `photo`.
 * @returns {File} File.
 */
export const createImageFile = (blob, prefix) => {
  const { type } = blob;
  const extension = /** @type {string} */ (mime.getExtension(type));

  return new File([blob], `${prefix}-${getTimestampFileName(extension)}`, { type });
};
