import { hasImageTransformation } from '$lib/services/integrations/media-libraries/default';

/**
 * @import { SharedMediaLibraryOptions } from '$lib/types/public';
 */

/**
 * Check if an image created in the CMS is too large to be uploaded. This is checked before the user
 * leaves the panel, where the image can still be cropped or resized. An image that’s going to be
 * transformed, which may make it smaller, is only checked after that, like any other file.
 * @param {File} file Image.
 * @param {SharedMediaLibraryOptions} options Options of the media library the image goes to.
 * @returns {boolean} Result.
 */
export const isImageTooLarge = (file, { max_file_size: maxSize = Infinity, transformations }) =>
  file.size > maxSize && !hasImageTransformation(file.type, transformations);
