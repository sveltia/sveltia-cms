/**
 * @import {
 * ExpandedImageField,
 * ImagePropertyField,
 * ImagePropertyFieldProps,
 * MediaPropertyName,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * ImagePropertyName,
 * RichTextImagePropertyName,
 * VideoPropertyName,
 * } from '$lib/types/public';
 */

/**
 * Properties an Image field can hold with the `fields` option. The order is that of the
 * documentation.
 * @type {ImagePropertyName[]}
 */
export const IMAGE_PROPERTY_NAMES = [
  'src',
  'alt',
  'title',
  'caption',
  'description',
  'credit',
  'width',
  'height',
  'focus',
  'created_date',
  'latitude',
  'longitude',
];

/**
 * Properties a Video field can hold with the `fields` option. The order is that of the
 * documentation.
 * @type {VideoPropertyName[]}
 */
export const VIDEO_PROPERTY_NAMES = [
  'src',
  'title',
  'caption',
  'description',
  'credit',
  'width',
  'height',
  'duration',
];

/**
 * Properties the built-in image component can hold with the `image_fields` option of the RichText
 * and Markdown fields.
 * @type {RichTextImagePropertyName[]}
 */
export const RICH_TEXT_IMAGE_PROPERTY_NAMES = [...IMAGE_PROPERTY_NAMES, 'link', 'class'];

/**
 * Properties holding text, which can be translated even if the image itself is the same in every
 * locale.
 * @type {ImagePropertyName[]}
 */
export const IMAGE_TEXT_PROPERTY_NAMES = ['alt', 'title', 'caption', 'description', 'credit'];

/**
 * Properties read from the Exif data of the image file.
 * @type {MediaPropertyName[]}
 */
export const EXIF_IMAGE_PROPERTY_NAMES = ['created_date', 'latitude', 'longitude'];

/**
 * Properties telling about the image or video file itself, which are read from it.
 * @type {MediaPropertyName[]}
 */
export const FILE_IMAGE_PROPERTY_NAMES = [
  'width',
  'height',
  'duration',
  ...EXIF_IMAGE_PROPERTY_NAMES,
];

/**
 * Properties that are `null` if they’re empty, as they hold a number or an object. The others hold
 * a string.
 * @type {MediaPropertyName[]}
 */
const NULLABLE_IMAGE_PROPERTY_NAMES = [
  'width',
  'height',
  'duration',
  'focus',
  'latitude',
  'longitude',
];

/**
 * Properties an AI model can generate with the `use_ai` option.
 * @type {ImagePropertyName[]}
 */
export const AI_IMAGE_PROPERTY_NAMES = ['alt', 'description', 'focus'];

/**
 * Get the properties a field can hold with the `fields` option.
 * @param {string} fieldType Field type: `image` or `video`.
 * @returns {MediaPropertyName[]} Property names.
 */
export const getMediaPropertyNames = (fieldType) =>
  fieldType === 'video' ? VIDEO_PROPERTY_NAMES : IMAGE_PROPERTY_NAMES;

/**
 * Get the property the given subfield of an expanded Image field holds. See `expandImageField()` in
 * `services/config/image-fields.js`.
 * @param {Record<string, any> | undefined} fieldConfig Field configuration.
 * @returns {MediaPropertyName | undefined} Property name, or `undefined` for any other field.
 */
export const getImageProperty = (fieldConfig) => fieldConfig?._imageProperty;

/**
 * Get the value a property has if it’s empty.
 * @param {MediaPropertyName | RichTextImagePropertyName} property Property name.
 * @returns {null | ''} Value.
 */
export const getEmptyImagePropertyValue = (property) =>
  /** @type {string[]} */ (NULLABLE_IMAGE_PROPERTY_NAMES).includes(property) ? null : '';

/**
 * Check whether the given field is a property of an image an AI model can generate, as the `use_ai`
 * option allows.
 * @param {Record<string, any>} fieldConfig Field configuration.
 * @returns {fieldConfig is ImagePropertyField} Result.
 */
export const isGeneratedImageProperty = (fieldConfig) =>
  fieldConfig.use_ai === true &&
  AI_IMAGE_PROPERTY_NAMES.includes(
    /** @type {ImagePropertyName} */ (getImageProperty(fieldConfig)),
  );

/**
 * Check whether the given field is an Image or Video field with the `fields` option, expanded into
 * an Object field, or a List field if it takes multiple files.
 * @param {Record<string, any> | undefined} fieldConfig Field configuration.
 * @returns {fieldConfig is ExpandedImageField} Result.
 */
export const isExpandedImageField = (fieldConfig) => !!fieldConfig?._imageFields;

/**
 * Get the subfield holding the source of an image or a video.
 * @param {Field[]} fields Subfields of an expanded Image or Video field, or fields of the built-in
 * image component.
 * @returns {ImagePropertyField | undefined} Subfield. It’s always there in an expanded field.
 */
export const getImageSrcField = (fields) =>
  /** @type {ImagePropertyField | undefined} */ (
    fields.find((field) => getImageProperty(field) === 'src')
  );

/**
 * Get the type an expanded field had before, which its source still has.
 * @param {ExpandedImageField} fieldConfig Field configuration.
 * @returns {'image' | 'video'} Field type.
 */
export const getExpandedFieldType = ({ fields }) =>
  /** @type {ImagePropertyField} */ (getImageSrcField(fields)).widget === 'video'
    ? 'video'
    : 'image';

/**
 * Get the part of a key path shared by the properties of the same image.
 * @param {FieldKeyPath} keyPath Key path of a property, e.g. `cover.alt`, or `body:c12:alt` for the
 * built-in image component, whose fields are the properties.
 * @returns {string} Prefix, e.g. `cover.` or `body:c12:`.
 */
export const getImageKeyPathPrefix = (keyPath) =>
  keyPath.slice(0, Math.max(keyPath.lastIndexOf('.'), keyPath.lastIndexOf(':')) + 1);

/**
 * Get the key path of the image source next to the given property of the same image.
 * @param {Pick<ImagePropertyFieldProps, '_imageSrcName'>} fieldConfig Configuration of the
 * property’s subfield.
 * @param {FieldKeyPath} keyPath Key path of the property, e.g. `cover.alt`.
 * @returns {FieldKeyPath} Key path of the source, e.g. `cover.src`.
 */
export const getImageSrcKeyPath = ({ _imageSrcName: srcName }, keyPath) =>
  `${getImageKeyPathPrefix(keyPath)}${srcName}`;

/**
 * Check whether the given field is a property of an image that hasn’t been selected, so there’s
 * nothing to describe yet and an empty property isn’t an error. That doesn’t apply to a locale
 * without the source, which only the default locale has if it’s not localized.
 * @param {Record<string, any>} fieldConfig Field configuration.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @param {Record<string, any>} valueMap Flattened values.
 * @returns {boolean} Result.
 */
export const isPropertyWithoutImage = (fieldConfig, keyPath, valueMap) => {
  const property = getImageProperty(fieldConfig);

  if (!property || property === 'src') {
    return false;
  }

  const srcKeyPath = getImageSrcKeyPath(
    /** @type {ImagePropertyFieldProps} */ (fieldConfig),
    keyPath,
  );

  return srcKeyPath in valueMap && !valueMap[srcKeyPath];
};
