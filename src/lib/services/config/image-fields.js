import { isObject } from '@sveltia/utils/object';

import { forEachFieldHolder } from '$lib/services/config/field-holders';
import { replaceFields } from '$lib/services/config/field-lists';
import { getSubFields } from '$lib/services/config/parser/utils/fields';
import {
  getMediaPropertyNames,
  IMAGE_TEXT_PROPERTY_NAMES,
  isExpandedImageField,
  RICH_TEXT_IMAGE_PROPERTY_NAMES,
} from '$lib/services/contents/fields/image/properties';
import {
  isFieldI18nDisabled,
  isFieldMirrored,
  isFieldTranslatable,
} from '$lib/services/contents/i18n/fields';
import { isMultiple } from '$lib/services/integrations/media-libraries/multiple';

/**
 * @import {
 * ExpandedImageField,
 * ImagePropertyField,
 * MediaPropertyName,
 * } from '$lib/types/private';
 * @import {
 * CmsConfig,
 * EditorComponentDefinition,
 * Field,
 * ImagePropertyOptions,
 * MarkdownField,
 * RichTextField,
 * RichTextImagePropertyName,
 * VideoPropertyOptions,
 * } from '$lib/types/public';
 */

/**
 * Options of an Image or Video field that apply to the file, which go to the subfield holding the
 * source. The others, such as `label`, `hint` and `required`, stay with the expanded field.
 */
const SRC_OPTIONS = [
  'accept',
  'allow_multiple',
  'choose_url',
  'media_folder',
  'public_folder',
  'media_library',
  'media_libraries',
  'pattern',
  'unique',
];

/**
 * Options of each property’s subfield that make up its input.
 * @type {Record<MediaPropertyName | RichTextImagePropertyName, Record<string, any>>}
 */
const PROPERTY_OPTIONS = {
  src: { widget: 'image' },
  alt: { widget: 'string' },
  title: { widget: 'string' },
  caption: { widget: 'string' },
  description: { widget: 'text' },
  credit: { widget: 'text' },
  // The preview shows the image itself, so the numbers below would only be noise there
  width: { widget: 'number', value_type: 'int', min: 1, preview: false },
  height: { widget: 'number', value_type: 'int', min: 1, preview: false },
  duration: { widget: 'number', value_type: 'int', min: 0, preview: false },
  focus: {
    widget: 'object',
    preview: false,
    fields: ['x', 'y'].map((name) => ({
      name,
      widget: 'number',
      value_type: 'float',
      min: 0,
      max: 100,
      required: false,
    })),
  },
  created_date: { widget: 'datetime', preview: false },
  // Nobody steps through coordinates, so the buttons are hidden
  latitude: { widget: 'number', value_type: 'float', min: -90, max: 90, step: -1, preview: false },
  longitude: {
    widget: 'number',
    value_type: 'float',
    min: -180,
    max: 180,
    step: -1,
    preview: false,
  },
  link: { widget: 'string' },
  class: { widget: 'string' },
};

/**
 * Get the name of the property given in an item of the `fields` or `image_fields` option.
 * @param {unknown} item Item: a property name, or an object with a `property` or a `name`.
 * @returns {unknown} Name, which may not be that of a property.
 */
export const getItemPropertyName = (item) => {
  if (!isObject(item)) {
    return item;
  }

  const { property, name } = /** @type {Record<string, unknown>} */ (item);

  return property ?? name;
};

/**
 * Get the property an item of the `fields` option refers to.
 * @param {unknown} item Item: a property name, or an object with a `property` or a `name`.
 * @param {string} [fieldType] Field type: `image` or `video`.
 * @returns {MediaPropertyName | undefined} Property name, or `undefined` if there’s no such
 * property, which the parser reports.
 */
export const getItemProperty = (item, fieldType = 'image') => {
  const name = /** @type {MediaPropertyName} */ (getItemPropertyName(item));

  return getMediaPropertyNames(fieldType).includes(name) ? name : undefined;
};

/**
 * Get the `i18n` option of a property. Text can be translated whenever the field has i18n enabled,
 * even if the image is the same in every locale, while anything else goes with the image.
 * @param {MediaPropertyName} property Property name.
 * @param {Field['i18n']} i18n `i18n` option of the Image field.
 * @returns {Field['i18n']} Option for the property’s subfield.
 */
const getPropertyI18n = (property, i18n) => {
  if (isFieldI18nDisabled(i18n)) {
    return undefined;
  }

  // An Object field can’t use the `duplicate_if_empty` strategy
  const text = /** @type {string[]} */ (IMAGE_TEXT_PROPERTY_NAMES).includes(property);

  return text || (property === 'focus' && isFieldTranslatable(i18n)) ? true : i18n;
};

/**
 * Property selected with the `fields` option.
 * @typedef {object} SelectedImageProperty
 * @property {MediaPropertyName} property Property name.
 * @property {Omit<ImagePropertyOptions | VideoPropertyOptions, 'property'>} options Options, with
 * at least the name of the subfield.
 */

/**
 * Get the properties selected with the `fields` option, leaving out any invalid or repeated one,
 * which the parser reports. Nothing works without the source, so it’s added if it’s missing.
 * @param {unknown[]} items Option value.
 * @param {string} [fieldType] Field type: `image` or `video`.
 * @returns {SelectedImageProperty[]} Properties.
 */
export const selectImageProperties = (items, fieldType) => {
  /** @type {Map<MediaPropertyName, SelectedImageProperty>} */
  const selected = new Map();

  items.forEach((item) => {
    const property = getItemProperty(item, fieldType);

    if (property && !selected.has(property)) {
      const { property: _property, ...options } = /** @type {ImagePropertyOptions} */ (
        isObject(item) ? item : { name: item }
      );

      // An AI model can only look at an image
      if (fieldType === 'video') {
        delete (/** @type {ImagePropertyOptions} */ (options).use_ai);
      }

      selected.set(property, { property, options });
    }
  });

  return [
    ...(selected.has('src')
      ? []
      : [/** @type {SelectedImageProperty} */ ({ property: 'src', options: { name: 'src' } })]),
    ...selected.values(),
  ];
};

/**
 * Create the subfield holding a property.
 * @param {SelectedImageProperty} selected Property.
 * @param {object} context Context.
 * @param {string} context.srcName Name of the subfield holding the source.
 * @param {Record<string, any>} context.srcOptions Options of the Image field that go to the source.
 * @param {boolean | string[]} context.srcRequired Whether the source is required.
 * @param {Field['i18n']} context.i18n `i18n` option of the Image field.
 * @param {boolean} [context.omitEmpty] Whether to leave an empty optional property out of the
 * output, as for the image of an SEO field.
 * @returns {ImagePropertyField} Subfield.
 */
const createPropertyField = (
  { property, options },
  { srcName, srcOptions, srcRequired, i18n: fieldI18n, omitEmpty = false },
) => {
  const isSrc = property === 'src';
  const { fields, ...defaultOptions } = PROPERTY_OPTIONS[property];
  const i18n = options.i18n ?? getPropertyI18n(property, fieldI18n);
  const i18nOption = i18n === undefined ? {} : { i18n };

  return /** @type {any} */ ({
    ...defaultOptions,
    ...(isSrc ? srcOptions : {}),
    ...options,
    ...(isSrc ? { multiple: false } : {}),
    // An image without a description or a measured value is fine unless told otherwise, and a
    // property the user can’t fill in would block the save for good. The focal point is at the
    // center if it’s not set
    required: isSrc
      ? srcRequired
      : property !== 'focus' && options.readonly !== true && (options.required ?? false),
    ...i18nOption,
    // The focal point is localized as a whole
    ...(fields
      ? { fields: fields.map((/** @type {Field} */ field) => ({ ...field, ...i18nOption })) }
      : {}),
    ...(omitEmpty ? { _omitEmpty: true } : {}),
    _imageProperty: property,
    _imageSrcName: srcName,
  });
};

/**
 * Get the property an item of the `image_fields` option refers to.
 * @param {unknown} item Item, the same as that of the `fields` option.
 * @returns {RichTextImagePropertyName | undefined} Property name, or `undefined` if there’s no such
 * property, which the parser reports.
 */
export const getRichTextItemProperty = (item) => {
  const name = getItemPropertyName(item);

  return /** @type {unknown[]} */ (RICH_TEXT_IMAGE_PROPERTY_NAMES).includes(name)
    ? /** @type {RichTextImagePropertyName} */ (name)
    : undefined;
};

/**
 * Create the fields of the built-in image component from the `image_fields` option. Each is named
 * after its property, as the names only exist within the editor.
 * @param {NonNullable<(MarkdownField | RichTextField)['image_fields']>} items Option value.
 * @param {(property: string) => string} getLabel Function to get the default label of a property.
 * @returns {Field[]} Fields, starting with the source. A text property that isn’t listed gets a
 * hidden field, so the text an image already has is kept.
 */
export const createRichTextImageFields = (items, getLabel) => {
  /** @type {Map<RichTextImagePropertyName, Record<string, any>>} */
  const selected = new Map([['src', {}]]);

  items.forEach((item) => {
    const property = getRichTextItemProperty(item);

    // An unknown or repeated property is reported by the parser
    if (property && !(selected.has(property) && property !== 'src')) {
      selected.set(property, isObject(item) ? /** @type {Record<string, any>} */ (item) : {});
    }
  });

  const fields = [...selected].map(([property, { name: _n, property: _p, ...options }]) => ({
    ...createPropertyField(
      {
        property: /** @type {MediaPropertyName} */ (property),
        options: {
          name: property,
          ...options,
          ...(options.label ? {} : { label: getLabel(property) }),
        },
      },
      { srcName: 'src', srcOptions: {}, srcRequired: true, i18n: undefined },
    ),
    ...(property === 'class' && Array.isArray(options.options) ? { widget: 'select' } : {}),
  }));

  const hiddenFields = /** @type {RichTextImagePropertyName[]} */ ([
    ...IMAGE_TEXT_PROPERTY_NAMES,
    'link',
    'class',
  ])
    .filter((property) => !selected.has(property))
    .map((property) => ({ name: property, widget: 'hidden', required: false }));

  return /** @type {any[]} */ ([
    ...fields,
    ...hiddenFields,
    // Whether the image was written in HTML, see `getImageTagEnd()`
    { name: 'html', widget: 'hidden', required: false },
  ]);
};

/**
 * Convert a default value given as for a field without the `fields` option.
 * @param {any} value Path or URL, or a list of them if the field takes multiple images.
 * @param {string} srcName Name of the subfield holding the source.
 * @returns {any} Object, or a list of objects. Anything else is returned as is.
 */
const convertDefaultValue = (value, srcName) => {
  if (Array.isArray(value)) {
    return value.map((item) => convertDefaultValue(item, srcName));
  }

  return typeof value === 'string' && value ? { [srcName]: value } : value;
};

/**
 * Remove the options that are `undefined`.
 * @param {Record<string, any>} options Options.
 * @returns {Record<string, any>} Options.
 */
const omitUndefined = (options) =>
  Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));

/**
 * Expand an Image or Video field with the `fields` option into an Object field with a subfield for
 * each property, or a List field of such objects if it takes multiple files. The source is then an
 * ordinary Image or Video field, so everything handling media files finds it as usual. The expanded
 * fields are told apart by their internal `_image…` options, which a Video field has as well.
 * @param {Record<string, any>} field Image or Video field configuration.
 * @param {object} [options] Options.
 * @param {CmsConfig} [options.cmsConfig] Configuration being prepared, whose media library options
 * can allow multiple images.
 * @returns {ExpandedImageField} Expanded field.
 */
export const expandImageField = (field, { cmsConfig } = {}) => {
  const {
    widget: fieldType,
    fields: items,
    multiple: _multiple,
    default: defaultValue,
    default_localized: localizedDefault,
    min,
    max,
    ...rest
  } = field;

  const { i18n, required = true } = rest;
  const multiple = isMultiple(/** @type {any} */ (field), cmsConfig);
  const properties = selectImageProperties(items, fieldType);

  const { name: srcName } = /** @type {SelectedImageProperty} */ (
    properties.find(({ property }) => property === 'src')
  ).options;

  /**
   * Get the options that go to the source, or those that stay with the field.
   * @param {boolean} forSrc Whether to get the former.
   * @returns {Record<string, any>} Options.
   */
  const pickOptions = (forSrc) =>
    Object.fromEntries(
      Object.entries(rest).filter(([name]) => SRC_OPTIONS.includes(name) === forSrc),
    );

  const context = {
    srcName,
    srcOptions: { ...pickOptions(true), widget: fieldType },
    // An item of a list can’t go without an image
    srcRequired: multiple || required,
    i18n,
    omitEmpty: !!rest._omitEmpty,
  };

  return /** @type {any} */ ({
    ...pickOptions(false),
    widget: multiple ? 'list' : 'object',
    ...(isFieldMirrored(i18n) || isFieldI18nDisabled(i18n) ? {} : { i18n: true }),
    ...(multiple ? omitUndefined({ min, max, thumbnail: srcName }) : {}),
    ...omitUndefined({
      default: convertDefaultValue(defaultValue, srcName),
      default_localized: isObject(localizedDefault)
        ? Object.fromEntries(
            Object.entries(localizedDefault).map(([locale, value]) => [
              locale,
              convertDefaultValue(value, srcName),
            ]),
          )
        : undefined,
    }),
    fields: properties.map((property) => createPropertyField(property, context)),
    _imageFields: items,
  });
};

/**
 * Point a key path naming an expanded Image field, e.g. `cover`, to the image source in it, e.g.
 * `cover.src`, so an option like `thumbnail` works the same whether or not the field has the
 * `fields` option.
 * @param {Field[]} fields Fields the key path refers to, already expanded.
 * @param {any} keyPath Key path, which can be prefixed with `fields.`. Anything but a string is
 * returned as is.
 * @param {string} itemSegment Segment standing for the items if the field takes multiple images:
 * `*` for all of them, or `0` for the first one.
 * @returns {any} Key path.
 */
export const resolveImageKeyPath = (fields, keyPath, itemSegment) => {
  if (typeof keyPath !== 'string') {
    return keyPath;
  }

  const segments = keyPath.replace(/^fields\./, '').split('.');
  /** @type {any} */
  let field;

  const found = segments.every((segment) => {
    // An item of a List field, whose subfields are looked up next
    if (field?.widget === 'list' && /^(?:\*|\d+)$/.test(segment)) {
      return true;
    }

    field = (field ? getSubFields(field) : fields).find(({ name }) => name === segment);

    return !!field;
  });

  if (!found || !isExpandedImageField(field)) {
    return keyPath;
  }

  const srcName = field.fields[0]._imageSrcName;
  const needsItem = field.widget === 'list' && segments.at(-1) === field.name;

  return [keyPath, ...(needsItem ? [itemSegment] : []), srcName].join('.');
};

/**
 * Expand the Image and Video fields with the `fields` option in the given list, at any depth, in
 * place. The
 * `thumbnail` options naming one of them are updated accordingly.
 * @param {any} fields Field list. Ignored if it’s not an array.
 * @param {object} [options] Options. See {@link expandImageField}.
 * @param {CmsConfig} [options.cmsConfig] Configuration being prepared.
 */
export const expandImageFieldList = (fields, options) => {
  replaceFields(
    fields,
    (field) =>
      // Anything but a list is reported against the JSON schema
      (field.widget === 'image' || field.widget === 'video') && Array.isArray(field.fields)
        ? expandImageField(field, options)
        : field,
    (field) => {
      if ('thumbnail' in field) {
        field.thumbnail = resolveImageKeyPath(
          getSubFields(/** @type {any} */ (field)),
          field.thumbnail,
          '0',
        );
      }
    },
  );
};

/**
 * Expand the Image fields with the `fields` option in the given configuration, in place. The option
 * has been checked against the JSON schema by then, so the configuration is as the user wrote it
 * up to that point.
 * @param {CmsConfig} cmsConfig Configuration. It must be a copy of the one given by the user.
 */
export const expandConfigImageFields = (cmsConfig) => {
  forEachFieldHolder(cmsConfig, ({ fields }) => {
    expandImageFieldList(fields, { cmsConfig });
  });

  // The list has been cleared of anything but objects
  cmsConfig.collections?.forEach((/** @type {any} */ collection) => {
    const { field_groups: groups, thumbnail } = collection;

    // The field groups are only merged into `fields` later on
    const fields = [
      collection.fields,
      ...(Array.isArray(groups) ? groups.map((group) => group?.fields) : []),
    ]
      .filter((list) => Array.isArray(list))
      .flat();

    if (thumbnail) {
      collection.thumbnail = Array.isArray(thumbnail)
        ? thumbnail.map((keyPath) => resolveImageKeyPath(fields, keyPath, '*'))
        : resolveImageKeyPath(fields, thumbnail, '*');
    }
  });
};

/**
 * Expand the Image fields with the `fields` option in the given editor component definition, in
 * place. See {@link expandImageField}.
 * @param {EditorComponentDefinition} definition Definition.
 */
export const expandEditorComponentImageFields = (definition) => {
  expandImageFieldList(definition.fields);

  if (definition.thumbnail) {
    definition.thumbnail = resolveImageKeyPath(definition.fields, definition.thumbnail, '0');
  }
};
