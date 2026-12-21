import { isObject } from '@sveltia/utils/object';

import { forEachFieldHolder } from '$lib/services/config/field-holders';
import { replaceFields } from '$lib/services/config/field-lists';
import { getItemPropertyName } from '$lib/services/config/image-fields';
import { isSeoPropertyName } from '$lib/services/contents/fields/seo/properties';

/**
 * @import { ExpandedSeoField } from '$lib/types/private';
 * @import { CmsConfig, Field, SeoPropertyName, SeoPropertyOptions } from '$lib/types/public';
 */

/**
 * Properties of an SEO field without the `fields` option.
 * @type {SeoPropertyName[]}
 */
export const DEFAULT_SEO_PROPERTIES = ['title', 'description'];

/**
 * Options of each property’s subfield that make up its input, along with the default of the
 * `length` option.
 * @type {Record<SeoPropertyName, Record<string, any>>}
 */
const PROPERTY_OPTIONS = {
  title: { widget: 'string', length: [50, 60] },
  description: { widget: 'text', length: [120, 160] },
  // A page has one image, even if the media library allows several files by default
  image: { widget: 'image', multiple: false },
  canonical: { widget: 'string' },
  noindex: { widget: 'boolean' },
  keywords: { widget: 'list' },
};

/**
 * Check whether an item of the `fields` option is the definition of an ordinary field, which has a
 * field type, rather than a property.
 * @param {unknown} item Item.
 * @returns {item is Field} Result.
 */
export const isOrdinaryField = (item) =>
  isObject(item) && 'widget' in /** @type {Record<string, unknown>} */ (item);

/**
 * Get the property an item of the `fields` option refers to.
 * @param {unknown} item Item: a property name, or an object with a `property` or a `name`.
 * @returns {SeoPropertyName | undefined} Property name, or `undefined` for an ordinary field, or if
 * there’s no such property, which the parser reports.
 */
export const getSeoItemProperty = (item) => {
  if (isOrdinaryField(item)) {
    return undefined;
  }

  const propertyName = getItemPropertyName(item);

  return isSeoPropertyName(propertyName) ? propertyName : undefined;
};

/**
 * Create the subfields from the `fields` option, leaving out any invalid or repeated property,
 * which the parser reports. An empty optional value is never saved, because a template that only
 * falls back to something else if there’s no value would use it.
 * @param {unknown[]} items Option value.
 * @param {Field['i18n']} fieldI18n `i18n` option of the SEO field, which the properties share.
 * @returns {Field[]} Subfields.
 */
const createSubfields = (items, fieldI18n) => {
  /** @type {Set<SeoPropertyName>} */
  const properties = new Set();

  return items.flatMap((item) => {
    if (isOrdinaryField(item)) {
      return [/** @type {any} */ ({ ...item, _omitEmpty: true })];
    }

    const property = getSeoItemProperty(item);

    if (!property || properties.has(property)) {
      return [];
    }

    properties.add(property);

    const { property: _property, ...options } = /** @type {SeoPropertyOptions} */ (
      isObject(item) ? item : { name: item }
    );

    const i18n = options.i18n ?? fieldI18n;

    return [
      /** @type {any} */ ({
        ...PROPERTY_OPTIONS[property],
        ...options,
        // A property that has to be filled in but can’t be edited would block the save for good
        required: options.readonly !== true && (options.required ?? false),
        ...(i18n === undefined ? {} : { i18n }),
        _seoProperty: property,
        _omitEmpty: true,
      }),
    ];
  });
};

/**
 * Expand an SEO field into an Object field with a subfield for each property, so everything
 * handling the values, such as validation, i18n and media files, works as usual. The expanded
 * fields are told apart by their internal `_seo…` options.
 * @param {Record<string, any>} field SEO field configuration.
 * @returns {ExpandedSeoField} Expanded field.
 */
export const expandSeoField = ({ widget: _widget, fields, ...rest }) => {
  // Anything but a list is reported against the JSON schema
  const items = Array.isArray(fields) && fields.length ? fields : DEFAULT_SEO_PROPERTIES;

  return /** @type {any} */ ({
    ...rest,
    widget: 'object',
    fields: createSubfields(items, rest.i18n),
    // An optional object that has been removed would otherwise be saved as `null`
    _omitEmpty: true,
    _seoFields: items,
  });
};

/**
 * Expand the SEO fields in the given list, at any depth, in place.
 * @param {any} fields Field list. Ignored if it’s not an array.
 */
export const expandSeoFieldList = (fields) => {
  replaceFields(fields, (field) => (field.widget === 'seo' ? expandSeoField(field) : field));
};

/**
 * Expand the SEO fields in the given configuration, in place. The fieldsets have to be expanded by
 * then, as they can hold one, and the Image fields afterwards, as the image of an SEO field can
 * have properties of its own.
 * @param {CmsConfig} cmsConfig Configuration. It must be a copy of the one given by the user.
 */
export const expandConfigSeoFields = (cmsConfig) => {
  forEachFieldHolder(cmsConfig, ({ fields }) => {
    expandSeoFieldList(fields);
  });
};
