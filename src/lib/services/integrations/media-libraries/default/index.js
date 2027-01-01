import { getPathInfo, isValidFileType } from '@sveltia/utils/file';
import { isObject } from '@sveltia/utils/object';

import { cmsConfig } from '$lib/services/config/state';
import { getMediaLibraryOptions } from '$lib/services/integrations/media-libraries';
import { findLibraryOptions } from '$lib/services/integrations/media-libraries/options';
import { getOrCreate } from '$lib/services/utils/cache';
import { isEquivalentFileExtension } from '$lib/services/utils/file';
import {
  DEFAULT_RASTER_IMAGE_CONVERSION_FORMAT,
  ENCODABLE_RASTER_IMAGE_FORMATS,
  RASTER_IMAGE_EXTENSION_REGEX,
  RASTER_IMAGE_FORMATS,
  SUPPORTED_IMAGE_TYPES,
  SUPPORTED_IMAGE_TYPES_WITH_HEIC,
} from '$lib/services/utils/media/image';
import { isAnimatedImage } from '$lib/services/utils/media/image/animation';
import { sniffRasterImageFormat } from '$lib/services/utils/media/image/sniff';
import { optimizeSVG, transformImage } from '$lib/services/utils/media/image/transform';
import { SUPPORTED_VIDEO_TYPES } from '$lib/services/utils/media/video';
import mime from '$lib/services/utils/mime';

/**
 * @import {
 * InternalImageTransformationOptions,
 * MediaLibraryAssetKind,
 * } from '$lib/types/private';
 * @import {
 * AssetMetadataField,
 * AssetMetadataOptions,
 * AssetTagOptions,
 * AssetThumbnailOptions,
 * DefaultMediaLibraryConfig,
 * FileTransformations,
 * MediaField,
 * RasterImageFormat,
 * RasterImageTransformationOptions,
 * } from '$lib/types/public';
 */

/**
 * Normalize a media library option holding a template, such as `filename_template`.
 * @param {unknown} template Option value.
 * @returns {string | undefined} Template, or `undefined` if it’s not a non-blank string.
 */
export const normalizeTemplate = (template) =>
  typeof template === 'string' && template.trim() ? template.trim() : undefined;

/**
 * Normalize the `max_file_size` media library option.
 * @param {unknown} size Option value.
 * @returns {number} Size in bytes, or `Infinity` if it’s not an integer, e.g. an empty YAML key.
 */
export const normalizeMaxFileSize = (size) =>
  typeof size === 'number' && Number.isInteger(size) ? size : Infinity;

/**
 * Normalize the `transformations` media library option.
 * @param {unknown} transformations Option value.
 * @returns {FileTransformations | undefined} Options, or `undefined` if it’s not an object.
 */
export const normalizeTransformations = (transformations) =>
  isObject(transformations) ? transformations : undefined;

/**
 * Types of the custom properties of the asset metadata.
 */
const METADATA_FIELD_TYPES = ['string', 'text', 'number', 'boolean', 'select'];

/**
 * Check whether the given item of the `fields` media library option defines a custom property of
 * the asset metadata: one with a name that can be a key and a known type.
 * @param {unknown} field Item.
 * @returns {field is AssetMetadataField} Result.
 */
const isMetadataField = (field) =>
  isObject(field) &&
  typeof field.name === 'string' &&
  !!field.name &&
  // Can’t be a key of the `fields` object
  field.name !== '__proto__' &&
  (field.widget === undefined || METADATA_FIELD_TYPES.includes(field.widget));

/**
 * Valid custom properties, keyed by the `fields` media library option, so the same list is given
 * each time and can be cached in turn.
 * @type {WeakMap<AssetMetadataField[], AssetMetadataField[]>}
 */
const metadataFieldCache = new WeakMap();
/**
 * Get the `config` of the given media library options.
 * @param {ReturnType<typeof getMediaLibraryOptions>} options Options.
 * @returns {Record<string, any>} Configuration, empty if there’s none.
 */
const getLibraryConfig = (options) => (typeof options === 'boolean' ? {} : (options?.config ?? {}));

/**
 * Get normalized default media library options.
 * @param {object} [options] Options.
 * @param {MediaField} [options.fieldConfig] Field configuration.
 * @returns {{ enabled: boolean, config: DefaultMediaLibraryConfig }} Options.
 */
export const getDefaultMediaLibraryOptions = ({ fieldConfig } = {}) => {
  const options = getMediaLibraryOptions({ fieldConfig });

  /** @type {DefaultMediaLibraryConfig} */
  const {
    max_file_size: maxSize,
    multiple,
    slugify_filename: slugify,
    filename_template: fileNameTemplate,
    transformations,
    folders,
  } = getLibraryConfig(options);

  return {
    enabled: options !== false,
    config: {
      max_file_size: normalizeMaxFileSize(maxSize),
      multiple: typeof multiple === 'boolean' ? multiple : false,
      slugify_filename: typeof slugify === 'boolean' ? slugify : false,
      filename_template: normalizeTemplate(fileNameTemplate),
      transformations: normalizeTransformations(transformations),
      folders: Array.isArray(folders)
        ? folders.filter((key) => typeof key === 'string')
        : undefined,
    },
  };
};

/**
 * Get the normalized asset metadata options of the default media library. They only exist at the
 * site level, as the metadata of an asset is shared by every field using the asset, and edited in
 * the Asset Library as well, where there’s no field.
 * @returns {{ enabled: boolean, fields?: AssetMetadataField[], tags?: AssetTagOptions }} Whether
 * new metadata is written, the valid custom properties and the tag options.
 */
export const getAssetMetadataOptions = () => {
  /** @type {AssetMetadataOptions} */
  const { metadata, fields, tags } = getLibraryConfig(getMediaLibraryOptions());

  return {
    enabled: metadata === true,
    fields: Array.isArray(fields)
      ? getOrCreate(metadataFieldCache, fields, () => fields.filter(isMetadataField))
      : undefined,
    tags: isObject(tags) && typeof tags.collection === 'string' ? tags : undefined,
  };
};

/**
 * Get the URL template of the pre-built asset thumbnails provided by the site. It only exists at
 * the site level, so the shared `all` options, which {@link getMediaLibraryOptions} merges in, are
 * not read here.
 * @returns {string | undefined} Template, or `undefined` if it’s not a non-blank string.
 */
export const getAssetThumbnailTemplate = () => {
  const options = findLibraryOptions('default', cmsConfig.current, 'default');
  /** @type {AssetThumbnailOptions} */
  const { thumbnail } = getLibraryConfig(/** @type {any} */ (options));

  return normalizeTemplate(thumbnail);
};

/**
 * Normalize a format name to one of {@link RASTER_IMAGE_FORMATS}.
 * @param {string | undefined} format Format, like `jpeg`.
 * @returns {RasterImageFormat | undefined} Format, or `undefined` if it’s not one of them.
 */
const toRasterImageFormat = (format) =>
  format && /** @type {string[]} */ (RASTER_IMAGE_FORMATS).includes(format)
    ? /** @type {RasterImageFormat} */ (format)
    : undefined;

/**
 * Get the formats of a raster image file: the one its content says, and the one its type says. The
 * content is sniffed because a HEIC photo is often saved with a `.jpg` extension, and a `.heic`
 * file doesn’t get the `image/heic` type on every platform.
 * @param {File} file File.
 * @returns {Promise<{ sourceFormat?: RasterImageFormat, declaredFormat?: RasterImageFormat }>}
 * Formats. `sourceFormat` is `undefined` if the file isn’t a supported raster image.
 */
const getRasterImageFormats = async (file) => {
  const [type, subType] = file.type.split('/');

  if (type !== 'image' && !RASTER_IMAGE_EXTENSION_REGEX.test(file.name)) {
    return {};
  }

  const declaredFormat = toRasterImageFormat(subType);
  const sourceFormat = toRasterImageFormat(await sniffRasterImageFormat(file)) ?? declaredFormat;

  return { sourceFormat, declaredFormat };
};

/**
 * Check whether HEIC images are converted with the given transformations, either by a HEIC-specific
 * or a generic raster image transformation.
 * @param {FileTransformations | undefined} transformations File transformation options.
 * @returns {boolean} Result.
 */
export const canConvertHEIC = (transformations) =>
  !!(transformations?.heic ?? transformations?.raster_image);

/**
 * Adapt the file transformations to a file replacing an existing asset. The file takes over the
 * name of the asset, so a raster image has to be encoded in the format of that asset rather than
 * the configured one, while the other options, such as the size and quality, still apply. If the
 * format can’t be encoded, like AVIF or GIF, raster images are not transformed at all, so a file
 * already in that format can be used as is.
 * @param {FileTransformations | undefined} transformations File transformation options.
 * @param {string} assetName File name of the asset to be replaced.
 * @returns {FileTransformations | undefined} Adapted options. The options as is if the asset is not
 * a raster image.
 */
export const getReplacementTransformations = (transformations, assetName) => {
  if (!transformations || !RASTER_IMAGE_EXTENSION_REGEX.test(assetName)) {
    return transformations;
  }

  const { extension } = getPathInfo(assetName);

  const format = ENCODABLE_RASTER_IMAGE_FORMATS.find((_format) =>
    isEquivalentFileExtension(extension, _format),
  );

  if (!format) {
    return { svg: transformations.svg };
  }

  return Object.fromEntries(
    Object.entries(transformations).map(([key, options]) => [
      key,
      // Leave an empty key and `false`, which keeps a format from being transformed, alone
      key !== 'svg' && isObject(options) ? { ...options, format } : options,
    ]),
  );
};

/**
 * Get the MIME types an image field or picker accepts: the formats every browser displays, plus
 * HEIC if it’s converted on upload.
 * @param {FileTransformations | undefined} transformations File transformation options.
 * @returns {string[]} MIME types.
 */
export const getAcceptedImageTypes = (transformations) =>
  canConvertHEIC(transformations) ? SUPPORTED_IMAGE_TYPES_WITH_HEIC : SUPPORTED_IMAGE_TYPES;

/**
 * Get the file types a File/Image/Video field or an asset picker accepts, as the value of the
 * `accept` attribute of a file input.
 * @param {object} args Arguments.
 * @param {string} [args.accept] File types configured with the `accept` option, which take
 * precedence.
 * @param {MediaLibraryAssetKind} [args.kind] Kind of the files picked, if limited to one, in which
 * case the image or video types are given, so the asset browser only offers those.
 * @param {FileTransformations | undefined} args.transformations File transformation options. HEIC
 * photos are accepted only if they’re converted on upload.
 * @returns {string | undefined} Comma-separated file types, or `undefined` if any file is accepted.
 */
export const getAcceptedFileTypes = ({ accept, kind, transformations }) => {
  if (accept !== undefined) {
    return accept;
  }

  if (kind === 'image') {
    return getAcceptedImageTypes(transformations).join(',');
  }

  return kind === 'video' ? SUPPORTED_VIDEO_TYPES.join(',') : undefined;
};

/**
 * Check whether a file or an asset is one of the given file types, matched by extension or MIME
 * type the same way the browser matches the `accept` attribute of a file input.
 * @param {{ name: string, type?: string }} file File or asset. An asset has no type, and a file may
 * come with an empty one, so the MIME type of the file extension is used then.
 * @param {string | undefined} accept Comma-separated file types, as given by
 * {@link getAcceptedFileTypes}. Any file is accepted if it’s `undefined` or blank.
 * @returns {boolean} Result.
 */
export const isAcceptedFile = ({ name, type }, accept) =>
  isValidFileType(
    /** @type {File} */ ({ name, type: type || mime.getType(name) || '' }),
    (accept ?? '')
      .split(',')
      .map((specifier) => specifier.trim())
      .filter(Boolean),
  );

/**
 * Find the transformation for a raster image: one specific to its format, or else the general one.
 * @param {FileTransformations} transformations File transformation options.
 * @param {string[]} formats Formats of the image, in order of precedence.
 * @returns {RasterImageTransformationOptions | undefined} Transformation, if any.
 */
const findRasterImageTransformation = (transformations, formats) => {
  const formatTransformations =
    /** @type {Record<string, RasterImageTransformationOptions | undefined>} */ (transformations);

  // An empty YAML key gives `null`, which is the same as not configured, while `false` keeps the
  // format from being transformed
  return (
    formats
      .map((format) => formatTransformations[format])
      .find((options) => options !== undefined && options !== null) ?? transformations.raster_image
  );
};

/**
 * Check if a transformation applies to an image of the given media type. This goes by the type
 * alone, so it’s only for an image whose type is known to be right, such as one created in the CMS.
 * @param {string} type Media type, e.g. `image/png`.
 * @param {FileTransformations | undefined} transformations File transformation options.
 * @returns {boolean} Result.
 */
export const hasImageTransformation = (type, transformations) => {
  if (!transformations) {
    return false;
  }

  return type === 'image/svg+xml'
    ? !!transformations.svg?.optimize
    : !!findRasterImageTransformation(transformations, [type.replace('image/', '')]);
};

/**
 * Get the transformation that applies to a raster image file.
 * @param {File} file File.
 * @param {FileTransformations} transformations File transformation options.
 * @returns {Promise<{ sourceFormat?: RasterImageFormat, transformation?:
 * RasterImageTransformationOptions }>} The format the file’s content says, `undefined` if the file
 * isn’t a supported raster image, and the transformation for it, if any.
 */
const getRasterImageTransformation = async (file, transformations) => {
  const { sourceFormat, declaredFormat } = await getRasterImageFormats(file);

  if (!sourceFormat) {
    return {};
  }

  // A format-specific transformation for the actual format first, then one for the declared
  // format, so a JPEG image saved with a `.png` extension is still converted with `png` options
  return {
    sourceFormat,
    transformation: findRasterImageTransformation(transformations, [
      sourceFormat,
      ...(declaredFormat ? [declaredFormat] : []),
    ]),
  };
};

/**
 * Check whether the given file keeps its format through the transformations: an SVG image, a file
 * other than a raster image, a raster image without a transformation for it, or one encoded again
 * in its own format, e.g. a WebP image with a `raster_image` transformation to WebP.
 * @param {File} file File.
 * @param {FileTransformations | undefined} transformations File transformation options.
 * @returns {Promise<boolean>} Result.
 */
export const keepsFileFormat = async (file, transformations) => {
  if (!transformations) {
    return true;
  }

  const { sourceFormat, transformation } = await getRasterImageTransformation(
    file,
    transformations,
  );

  return (
    !sourceFormat ||
    !transformation ||
    (transformation.format ?? DEFAULT_RASTER_IMAGE_CONVERSION_FORMAT) === sourceFormat
  );
};

/**
 * Process the given file by applying a transformation if available.
 * @param {File} file Original file.
 * @param {FileTransformations} transformations File transformation options. The options are
 * validated by the config parser, so they are used as is here.
 * @param {InternalImageTransformationOptions['onCrop']} [onCrop] Function called with the part of
 * an image that’s been kept, if it’s been cropped or padded.
 * @returns {Promise<File>} Transformed file, or the original file if no transformation is applied
 * or the transformation fails.
 * @throws {Error} If the file is a HEIC image to be converted that can’t be decoded. Browsers
 * other than Safari can’t display a HEIC image, so it’s not uploaded as is in that case.
 */
export const transformFile = async (file, transformations, onCrop) => {
  const [type, subType] = file.type.split('/');

  // Process SVG image
  if (type === 'image' && subType === 'svg+xml') {
    if (transformations.svg?.optimize) {
      return new File([await optimizeSVG(file)], file.name, { type: file.type });
    }

    return file;
  }

  // Process raster image
  const { sourceFormat, transformation } = await getRasterImageTransformation(
    file,
    transformations,
  );

  if (!sourceFormat) {
    return file;
  }

  // An animated GIF, WebP or PNG would be flattened to its first frame, as the browser decodes no
  // more, so it’s uploaded as is
  if (!transformation || (await isAnimatedImage(file, sourceFormat))) {
    return file;
  }

  const {
    format = DEFAULT_RASTER_IMAGE_CONVERSION_FORMAT,
    quality = 85,
    width,
    height,
    fit,
  } = transformation;

  /** @type {Blob} */
  let blob;

  try {
    blob = await transformImage(file, { format, quality, width, height, fit, onCrop });
  } catch (error) {
    if (sourceFormat === 'heic') {
      throw new Error('Failed to decode HEIC image', { cause: error });
    }

    // The browser can’t decode the file, so upload it as is instead of failing the whole
    // selection. This mirrors `optimizeSVG`, which also falls back to the original blob.
    return file;
  }

  // Name the file after the format actually produced, which can differ from the requested one:
  // without native WebP encoding and the fallback encoder, a browser exports PNG instead
  const [, newFormat] = blob.type.split('/');

  const newFileName = RASTER_IMAGE_EXTENSION_REGEX.test(file.name)
    ? file.name.replace(RASTER_IMAGE_EXTENSION_REGEX, `.${newFormat}`)
    : `${file.name}.${newFormat}`;

  return new File([blob], newFileName, { type: blob.type });
};
