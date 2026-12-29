/**
 * Get the value a new field is filled with in the existing content, shaped the way it would be
 * saved. The running configuration doesn’t know the field yet, so the draft serializer can’t be
 * used.
 */

import { cmsConfig } from '$lib/services/config';
import { INTERNAL_PROP_REGEX } from '$lib/services/contents/draft';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { isFieldRequired } from '$lib/services/contents/entry/fields';
import { parseDateTimeConfig } from '$lib/services/contents/fields/date-time/config';
import { convertMapLists } from '$lib/services/contents/fields/list/map';
import { getTypeSubFields } from '$lib/services/contents/fields/list/subfields';
import { tomlLibrary } from '$lib/services/contents/file/toml';
import { isPlainObject, isValueEmpty, unflattenKeys } from '$lib/services/utils/object';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 * @import { DateTimeField, Field } from '$lib/types/public';
 */

/**
 * @typedef {object} ShapeArgs
 * @property {InternalLocaleCode} locale Locale.
 * @property {boolean} isToml Whether the file is written as TOML.
 * @property {boolean} omitEmpty Whether the `omit_empty_optional_fields` output option is enabled.
 */

/**
 * Shape a value the way the field would save it: without the empty optional properties that are
 * left out, with a TOML date, and with the properties in the order of the subfields.
 * @param {any} value Value.
 * @param {Field} field Field configuration.
 * @param {ShapeArgs} args Arguments.
 * @returns {any} Value, or `undefined` if nothing is to be saved.
 */
const shapeValue = (value, field, args) => {
  const { locale, isToml, omitEmpty } = args;
  const { widget } = field;

  if (
    (omitEmpty || /** @type {Record<string, any>} */ (field)._omitEmpty) &&
    !isFieldRequired({ fieldConfig: field, locale }) &&
    isValueEmpty(value)
  ) {
    return undefined;
  }

  if (
    isToml &&
    widget === 'datetime' &&
    !parseDateTimeConfig(/** @type {DateTimeField} */ (field)).format
  ) {
    if (isValueEmpty(value)) {
      return undefined;
    }

    const date = new (tomlLibrary.get().TomlDate)(value);

    return date.isValid() ? date : value;
  }

  const {
    fields,
    types,
    typeKey = 'type',
    field: subfield,
  } = /** @type {{ fields?: Field[], types?: any[], typeKey?: string, field?: Field }} */ (field);

  /**
   * Shape the properties of an object holding the subfields.
   * @param {any} object Object. Anything else is returned as is.
   * @returns {any} Object.
   */
  const shapeObject = (object) => {
    if (!isPlainObject(object) || !(fields || types)) {
      return object;
    }

    const subfields = (types ? getTypeSubFields(types, object[typeKey]) : fields) ?? [];
    const names = subfields.map(({ name }) => name);

    const entries = [
      ...(types && Object.hasOwn(object, typeKey) ? [typeKey] : []),
      ...names.filter((name) => Object.hasOwn(object, name)),
      ...Object.keys(object).filter((key) => !names.includes(key) && !(types && key === typeKey)),
    ].map((key) => {
      const sub = subfields.find(({ name }) => name === key);

      return [key, sub ? shapeValue(object[key], sub, args) : object[key]];
    });

    return Object.fromEntries(entries.filter(([, val]) => val !== undefined));
  };

  if (widget === 'object') {
    return shapeObject(value);
  }

  if (widget === 'list' && Array.isArray(value)) {
    return value.map((item) => {
      if (!subfield) {
        return shapeObject(item);
      }

      // An item of a list with a single subfield holds its value, which stays even if empty
      return shapeValue(item, subfield, { ...args, omitEmpty: false }) ?? item;
    });
  }

  return value;
};

/**
 * Remove `null` and `undefined`, which TOML doesn’t have.
 * @param {any} value Value.
 * @returns {any} Value.
 */
const removeNulls = (value) => {
  if (Array.isArray(value)) {
    return value.filter((item) => item !== null && item !== undefined).map(removeNulls);
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, val]) => val !== null && val !== undefined)
        .map(([key, val]) => [key, removeNulls(val)]),
    );
  }

  return value;
};

/**
 * Get the value a new field is filled with.
 * @param {object} args Arguments.
 * @param {Field} args.field Field configuration.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {boolean} args.isToml Whether the file is written as TOML, which has to have the TOML
 * library loaded.
 * @returns {{ value: any } | undefined} Value, or `undefined` if nothing is to be added, e.g. a
 * field that isn’t translated in a locale other than the default.
 */
export const getFillValue = ({ field, locale, defaultLocale, isToml }) => {
  const content = getDefaultValues({ fields: [field], locale, defaultLocale });

  const values = unflattenKeys(
    Object.fromEntries(
      Object.entries(content).filter(([keyPath]) => !INTERNAL_PROP_REGEX.test(keyPath)),
    ),
  );

  if (!Object.hasOwn(values, field.name)) {
    return undefined;
  }

  const omitEmpty = !!cmsConfig.current?.output?.omit_empty_optional_fields;
  let value = shapeValue(values[field.name], field, { locale, isToml, omitEmpty });

  if (value === undefined || (isToml && value === null)) {
    return undefined;
  }

  // Store the List fields with the `map_key_field` option as maps
  value = convertMapLists({ [field.name]: value }, [field], false)[field.name];

  return { value: isToml ? removeNulls(value) : value };
};
