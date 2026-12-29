/**
 * @import {
 * RasterImageConversionFormat,
 * RasterImageFormat,
 * VectorImageFormat,
 * } from '$lib/types/public';
 */

/**
 * Raster image formats, including HEIC, which is an input format: only Safari displays it, so it
 * can only be uploaded where it’s converted.
 * @type {RasterImageFormat[]}
 */
export const RASTER_IMAGE_FORMATS = ['avif', 'gif', 'heic', 'jpeg', 'png', 'webp'];
/**
 * MIME types of a HEIC image. A HEIF file with a `.heif` extension has the `image/heif` type rather
 * than `image/heic`.
 */
export const HEIC_IMAGE_TYPES = ['image/heic', 'image/heif'];
/** MIME types of the raster image formats every browser displays, so HEIC is excluded. */
export const RASTER_IMAGE_TYPES = RASTER_IMAGE_FORMATS.filter((format) => format !== 'heic').map(
  (format) => `image/${format}`,
);
/**
 * Regex matching a raster image file extension, along with its dot, at the end of a file name. JPEG
 * files can also have a `.jpe` or `.jfif` extension, and HEIC files a `.heif` extension, so those
 * aliases are included.
 */
export const RASTER_IMAGE_EXTENSION_REGEX = /\.(?:avif|gif|heic|heif|jfif|jpe?g|jpe|png|webp)$/i;

/** @type {VectorImageFormat[]} */
export const VECTOR_IMAGE_FORMATS = ['svg'];
export const VECTOR_IMAGE_TYPES = ['image/svg+xml'];
/** Regex matching a vector image file extension, along with its dot, at the end of a file name. */
export const VECTOR_IMAGE_EXTENSION_REGEX = /\.(?:svg)$/i;

export const SUPPORTED_IMAGE_FORMATS = [...RASTER_IMAGE_FORMATS, ...VECTOR_IMAGE_FORMATS];
export const SUPPORTED_IMAGE_TYPES = [...RASTER_IMAGE_TYPES, ...VECTOR_IMAGE_TYPES];
/**
 * MIME types an image field accepts when HEIC images are converted on upload. Listing the HEIC
 * types in `accept` is what makes the file picker offer HEIC photos — and makes iOS Safari hand
 * them over as they are rather than transcoded to JPEG — so they’re only listed in that case.
 */
export const SUPPORTED_IMAGE_TYPES_WITH_HEIC = [...SUPPORTED_IMAGE_TYPES, ...HEIC_IMAGE_TYPES];

/**
 * Display labels of the supported image formats.
 * @type {Record<RasterImageFormat | VectorImageFormat, string>}
 */
export const IMAGE_FORMAT_LABELS = {
  avif: 'AVIF',
  gif: 'GIF',
  heic: 'HEIC',
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  svg: 'SVG',
};

/**
 * Get the labels of the image formats an `accept` list built from {@link SUPPORTED_IMAGE_TYPES} or
 * {@link SUPPORTED_IMAGE_TYPES_WITH_HEIC} covers, to tell the user which images are accepted.
 * @param {string | undefined} accept Accepted file type specifiers, comma-separated.
 * @returns {string[] | undefined} Labels, or `undefined` if the list isn’t one of those.
 */
export const getAcceptedImageFormatLabels = (accept) => {
  const withHeic = accept === SUPPORTED_IMAGE_TYPES_WITH_HEIC.join(',');

  if (!withHeic && accept !== SUPPORTED_IMAGE_TYPES.join(',')) {
    return undefined;
  }

  return SUPPORTED_IMAGE_FORMATS.filter((format) => withHeic || format !== 'heic').map(
    (format) => IMAGE_FORMAT_LABELS[format],
  );
};

/** @type {RasterImageConversionFormat[]} */
export const RASTER_IMAGE_CONVERSION_FORMATS = ['webp'];
/**
 * Format a raster image is converted to if a transformation has no `format` option.
 * @type {RasterImageConversionFormat}
 */
export const DEFAULT_RASTER_IMAGE_CONVERSION_FORMAT = 'webp';
/**
 * Raster image formats an image can be saved in: those every browser can encode, or the CMS can
 * with a library. The other formats can only be decoded.
 * @type {RasterImageFormat[]}
 */
export const ENCODABLE_RASTER_IMAGE_FORMATS = ['jpeg', 'png', 'webp'];

/**
 * Quality a JPEG or WebP image edited or created in the CMS is saved with. It’s higher than the
 * default of the image transformations, as the file may be transformed afterwards.
 */
export const EDITED_IMAGE_QUALITY = 92;
