import { _ } from '@sveltia/i18n';
import { isObject } from '@sveltia/utils/object';

import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { AssetMetadataField } from '$lib/types/public';
 */

/**
 * Custom property of the asset metadata, with the defaults filled in.
 * @typedef {object} NormalizedAssetMetadataField
 * @property {string} name Property name.
 * @property {string} label Label shown in the UI.
 * @property {'string' | 'text' | 'number' | 'boolean' | 'select'} widget Type of the value.
 * @property {boolean} i18n Whether the value is written in each of the site’s locales, which only
 * a `string` or `text` value can be.
 * @property {{ label: string, value: string }[]} options Options of a `select` value.
 */

/**
 * Normalize the given custom property, filling in its defaults.
 * @param {AssetMetadataField} field Property defined in the `fields` media library option.
 * @returns {NormalizedAssetMetadataField} Property.
 */
const normalizeField = ({ name, label, widget = 'string', i18n, options }) => ({
  name,
  label: typeof label === 'string' && label ? label : name,
  widget,
  i18n: i18n === true && (widget === 'string' || widget === 'text'),
  options: (Array.isArray(options) ? options : [])
    .flatMap((option) => {
      if (typeof option === 'string') {
        return [{ label: option, value: option }];
      }

      return isObject(option) && typeof option.value === 'string'
        ? [
            {
              label: typeof option.label === 'string' && option.label ? option.label : option.value,
              value: option.value,
            },
          ]
        : [];
    })
    // An empty value means no option is selected, and each value is listed once
    .filter(
      ({ value }, index, list) => !!value && list.findIndex((o) => o.value === value) === index,
    ),
});

/**
 * Normalized properties, keyed by the `fields` media library option, so they’re made once.
 * @type {WeakMap<AssetMetadataField[], NormalizedAssetMetadataField[]>}
 */
const fieldCache = new WeakMap();

/**
 * Get the custom properties of the asset metadata that the `fields` media library option defines.
 * @returns {NormalizedAssetMetadataField[]} Properties.
 */
export const getAssetMetadataFields = () => {
  const { fields } = getDefaultMediaLibraryOptions().config;

  if (!fields?.length) {
    return [];
  }

  // Each property is listed once, as the first one with the name
  return getOrCreate(fieldCache, fields, () =>
    fields
      .filter(({ name }, index) => fields.findIndex((field) => field.name === name) === index)
      .map(normalizeField),
  );
};

/**
 * Get the stored value of the given custom property. Only the object’s own properties are read, so
 * a property named like a built-in method, e.g. `constructor`, has no value until one is saved.
 * @param {Record<string, any> | undefined} values Values keyed by property name.
 * @param {string} name Property name.
 * @returns {any} Value, or `undefined` if there’s none.
 */
export const getFieldValue = (values, name) =>
  values && Object.hasOwn(values, name) ? values[name] : undefined;

/**
 * Get the text of the given value of a custom property to show in the UI: `Yes` or `No` for a
 * boolean, the label of the option for a `select` value, and the value itself otherwise.
 * @param {NormalizedAssetMetadataField} field Property.
 * @param {string | number | boolean} value Value, which isn’t localized.
 * @returns {string} Text.
 */
export const getFieldValueLabel = ({ widget, options }, value) => {
  if (typeof value === 'boolean') {
    return _(`boolean.${value}`);
  }

  if (widget === 'select') {
    return options.find((option) => option.value === value)?.label ?? String(value);
  }

  return String(value);
};

/**
 * Get the value of the given custom property to edit in the Edit Metadata dialog: text keyed by
 * locale for a localized property, a boolean or `undefined` for a `boolean` value, and text
 * otherwise. A stored value of another shape is shown where it can be, so the user sees what they
 * change: a value that isn’t localized yet goes in the first locale, and is kept once another
 * locale is filled in, while a property no longer localized shows the text of the first locale, or
 * the first text there is.
 * @param {NormalizedAssetMetadataField} field Property.
 * @param {unknown} value Stored value.
 * @param {string[]} locales Locales of the site, or the default locale key.
 * @returns {string | boolean | undefined | Record<string, string>} Value.
 */
export const getFieldEditValue = ({ widget, i18n }, value, locales) => {
  const localized = isObject(value) ? /** @type {Record<string, unknown>} */ (value) : undefined;

  if (i18n) {
    return Object.fromEntries(
      locales.map((locale, index) => {
        if (localized) {
          const text = localized[locale];

          return [locale, typeof text === 'string' ? text : ''];
        }

        return [locale, index === 0 && value !== undefined ? String(value) : ''];
      }),
    );
  }

  if (widget === 'boolean') {
    return typeof value === 'boolean' ? value : undefined;
  }

  if (localized) {
    const text = localized[locales[0]] ?? Object.values(localized)[0];

    return typeof text === 'string' ? text : '';
  }

  return value === undefined ? '' : String(value);
};

/**
 * Read the given text of a `number` value as a number. Only a decimal number is read, with an
 * optional sign, fraction and exponent, so text such as `0x1F` isn’t taken for another number.
 * Full-width characters are read as their ASCII equivalents.
 * @param {string} text Text.
 * @returns {number | undefined} Number, `NaN` if the text can’t be read, or `undefined` if it’s
 * empty.
 */
export const parseNumberText = (text) => {
  // Full-width digits, as typed with a Japanese or Chinese input method, are read as well
  const trimmed = text.normalize('NFKC').trim();

  if (!trimmed) {
    return undefined;
  }

  const number = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(trimmed) ? Number(trimmed) : NaN;

  return Number.isFinite(number) ? number : NaN;
};

/**
 * Get the options to list for a `select` value in the Edit Metadata dialog: the property’s options,
 * along with the given value if it isn’t one of them, e.g. once the option has been removed from
 * the configuration, so the value is shown as it is rather than as nothing.
 * @param {NormalizedAssetMetadataField} field Property.
 * @param {unknown} value Stored value.
 * @returns {{ label: string, value: string }[]} Options.
 */
export const getSelectOptions = ({ options }, value) =>
  typeof value === 'string' && !!value && !options.some((option) => option.value === value)
    ? [...options, { label: value, value }]
    : options;

/**
 * Get the text of the custom properties of an asset that a search can match: the text values in
 * every locale, and the labels of the options of the `select` values. Numbers and booleans aren’t
 * matched.
 * @param {Record<string, any> | undefined} values Values keyed by property name.
 * @param {NormalizedAssetMetadataField[]} [fields] Properties from {@link getAssetMetadataFields},
 * if already at hand.
 * @returns {string[]} Text.
 */
export const getCustomFieldSearchText = (values, fields = getAssetMetadataFields()) => {
  if (!values) {
    return [];
  }

  return fields.flatMap((field) => {
    const value = getFieldValue(values, field.name);

    if (typeof value === 'string') {
      return field.widget === 'select' ? [value, getFieldValueLabel(field, value)] : [value];
    }

    return isObject(value) ? /** @type {string[]} */ (Object.values(value)) : [];
  });
};
