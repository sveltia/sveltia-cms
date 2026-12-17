/**
 * @import { ExpandedSeoField, SeoPropertyField } from '$lib/types/private';
 * @import { SeoPropertyName } from '$lib/types/public';
 */

/**
 * Properties an SEO field can hold. The order is that of the documentation.
 * @type {SeoPropertyName[]}
 */
export const SEO_PROPERTY_NAMES = [
  'title',
  'description',
  'image',
  'canonical',
  'noindex',
  'keywords',
];

/**
 * Check whether the given value is the name of an SEO property.
 * @param {unknown} name Value.
 * @returns {name is SeoPropertyName} Result.
 */
export const isSeoPropertyName = (name) =>
  /** @type {unknown[]} */ (SEO_PROPERTY_NAMES).includes(name);

/**
 * Get the property the given subfield of an expanded SEO field holds. See `expandSeoField()` in
 * `services/config/seo-fields.js`.
 * @param {Record<string, any> | undefined} fieldConfig Field configuration.
 * @returns {SeoPropertyName | undefined} Property name, or `undefined` for any other field,
 * including an ordinary field listed along with the properties.
 */
export const getSeoProperty = (fieldConfig) => fieldConfig?._seoProperty;

/**
 * Check whether the given field is an SEO field, expanded into an Object field.
 * @param {Record<string, any> | undefined} fieldConfig Field configuration.
 * @returns {fieldConfig is ExpandedSeoField} Result.
 */
export const isExpandedSeoField = (fieldConfig) => !!fieldConfig?._seoFields;

/**
 * Find the subfield holding a property.
 * @param {ExpandedSeoField} fieldConfig Expanded SEO field.
 * @param {SeoPropertyName} property Property name.
 * @returns {SeoPropertyField | undefined} Subfield, or `undefined` if the property isn’t listed.
 */
export const findSeoPropertyField = ({ fields }, property) =>
  /** @type {SeoPropertyField | undefined} */ (
    fields.find((field) => getSeoProperty(field) === property)
  );
