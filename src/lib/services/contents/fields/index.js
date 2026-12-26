/**
 * @import { MediaLibraryAssetKind } from '$lib/types/private';
 * @import { BuiltInFieldType } from '$lib/types/public';
 */

/**
 * List of built-in field types.
 * @type {BuiltInFieldType[]}
 */
export const BUILTIN_FIELD_TYPES = [
  'boolean',
  'code',
  'color',
  'compute',
  'datetime',
  'file',
  'hidden',
  'image',
  'keyvalue',
  'list',
  'map',
  'markdown',
  'number',
  'object',
  'relation',
  'richtext',
  'select',
  'seo',
  'string',
  'text',
  'uuid',
  'video',
];

/**
 * List of field types that support a simple value: boolean, number or string.
 * @type {string[]}
 */
export const SIMPLE_VALUE_FIELD_TYPES = [
  'boolean',
  'color',
  'compute',
  'datetime',
  'map',
  'markdown',
  'number',
  'richtext',
  'string',
  'text',
  'uuid',
];

/**
 * List of field types whose value is always a string. Unlike the Number, Select and Relation field
 * types, which accept numeric values, anything stored in these fields can be safely stringified.
 * @type {string[]}
 */
export const STRING_VALUE_FIELD_TYPES = SIMPLE_VALUE_FIELD_TYPES.filter(
  (type) => !['boolean', 'number'].includes(type),
);

/**
 * List of field types that support media files.
 * @type {string[]}
 */
export const MEDIA_FIELD_TYPES = ['file', 'image', 'video'];

/**
 * Get the kind of media a field of the given type takes, if it’s limited to one.
 * @param {string} [fieldType] Field type.
 * @returns {MediaLibraryAssetKind | undefined} `image` for an Image field, `video` for a Video
 * field, or `undefined` for any other type, including a File field, which takes any file.
 */
export const getMediaFieldKind = (fieldType) =>
  fieldType === 'image' || fieldType === 'video' ? fieldType : undefined;

/**
 * List of field types that can have subfields and variable types.
 * @type {string[]}
 */
export const PARENT_FIELD_TYPES = ['list', 'object'];

/**
 * List of field types whose `fields` option can hold fields in the configuration, and so includes
 * of fieldsets. An SEO field can have ordinary fields along with its properties, and only becomes
 * an Object field after the includes are replaced.
 * @type {string[]}
 */
export const FIELD_HOLDER_TYPES = [...PARENT_FIELD_TYPES, 'seo'];

/**
 * List of field types that hold Markdown text, which can embed images.
 * @type {string[]}
 */
export const RICH_TEXT_FIELD_TYPES = ['richtext', 'markdown'];

/**
 * List of field types that hold free text, which can be translated.
 * @type {string[]}
 */
export const TEXT_FIELD_TYPES = ['text', 'string', ...RICH_TEXT_FIELD_TYPES];

/**
 * List of field types that support the `multiple` option.
 * @type {string[]}
 */
export const MULTI_VALUE_FIELD_TYPES = [...MEDIA_FIELD_TYPES, 'relation', 'select'];

/**
 * List of field types that support the `min` and `max` options.
 * @type {string[]}
 */
export const MIN_MAX_VALUE_FIELD_TYPES = [
  ...MULTI_VALUE_FIELD_TYPES,
  'datetime',
  'keyvalue',
  'list',
  'number',
];
