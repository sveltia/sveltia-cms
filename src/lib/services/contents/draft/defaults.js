import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { isArrayItemKeyPath } from '$lib/services/contents/entry/key-paths';
import {
  getDefaultValueMap as getCustomFieldDefaultValueMap,
  hasTypeDefault,
} from '$lib/services/contents/fields/custom/defaults';
import {
  applyDefaultTimeZone,
  zoneContainerDefault,
} from '$lib/services/contents/fields/date-time/default-zone';
import { GET_DEFAULT_VALUE_MAP_FUNCTIONS } from '$lib/services/contents/fields/defaults';
import {
  isFieldUnset,
  isFieldUnsettable,
  needsEmptyObject,
} from '$lib/services/contents/fields/unset';
import { isFieldI18nDisabled } from '$lib/services/contents/i18n/fields';
import { localizeDefaultValue } from '$lib/services/contents/i18n/options';

/**
 * @import {
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * PopulateDefaultValueArgs,
 * } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Populate the default value for the given field. Check if a dynamic default value is specified,
 * then look for the field configuration’s `default_localized` and `default` properties.
 * @param {PopulateDefaultValueArgs} args Arguments.
 * @returns {void} The `content` object is modified in place.
 */
export const populateDefaultValue = ({
  content,
  keyPath,
  fieldConfig: _fieldConfig,
  locale,
  defaultLocale,
  dynamicValues,
  allowUnset = true,
}) => {
  const fieldConfig = zoneContainerDefault({
    fieldConfig: localizeDefaultValue({ fieldConfig: _fieldConfig, locale, defaultLocale }),
    locale,
  });

  // @ts-ignore `default` is not defined in the Compute and custom field types
  const { widget: fieldType = 'string', default: defaultValue, i18n = false } = fieldConfig;

  // For non-default locales, only set the default value if the field is i18n-enabled
  if (locale !== defaultLocale && isFieldI18nDisabled(i18n)) {
    return;
  }

  // The `compute` field type doesn’t have the `default` option, so we just set an empty string,
  // otherwise the field won’t work properly
  if (fieldType === 'compute') {
    content[keyPath] = '';

    return;
  }

  const dynamicValue =
    // Ignore the dynamic value if the key path looks like an array item, e.g. `tags.0` or
    // `tags.0.name`, because lists are complicated to handle
    Object.hasOwn(dynamicValues, keyPath) && !isArrayItemKeyPath(keyPath)
      ? dynamicValues[keyPath].trim() || undefined
      : undefined;

  // With the `unset_optional_fields` output option, an optional field without a default value is
  // left out, unless a value for it or one of its subfields is given dynamically
  if (
    allowUnset &&
    defaultValue === undefined &&
    !hasTypeDefault(fieldType) &&
    dynamicValue === undefined &&
    isFieldUnsettable({ fieldConfig, keyPath, locale }) &&
    !Object.keys(dynamicValues).some((key) => key.startsWith(`${keyPath}.`))
  ) {
    return;
  }

  const getDefaultValue = customFieldTypeRegistry.has(fieldType)
    ? getCustomFieldDefaultValueMap
    : GET_DEFAULT_VALUE_MAP_FUNCTIONS[fieldType];

  if (getDefaultValue) {
    /**
     * Populate the default value of a subfield. A subfield of an Object field can have a dynamic
     * value of its own, given with the dot notation, e.g. `?author.name=John`, so the dynamic
     * values are passed down. Those of a List field item, e.g. `links.0.url`, are ignored above.
     * @param {PopulateDefaultValueArgs} subfieldArgs Arguments for the subfield.
     * @returns {void} The `content` object is modified in place.
     */
    const populateDefault = (subfieldArgs) =>
      populateDefaultValue({ ...subfieldArgs, dynamicValues, allowUnset });

    Object.assign(
      content,
      getDefaultValue({
        fieldConfig,
        keyPath,
        locale,
        defaultLocale,
        dynamicValue,
        dynamicValues,
        populateDefault,
      }),
    );

    // An object whose subfields can all be left unset has nothing but an empty one to show for it
    const { fields: subFields } = /** @type {{ fields?: Field[] }} */ (fieldConfig);

    if (
      fieldType === 'object' &&
      needsEmptyObject({ subFields, locale, defaultLocale }) &&
      isFieldUnset(content, keyPath)
    ) {
      content[keyPath] = {};
    }

    applyDefaultTimeZone({ content, keyPath, fieldConfig, locale, defaultLocale, dynamicValues });

    return;
  }

  // Handle simple string-type fields, including the built-in `color`, `uuid`, `string` and `text`
  // field types as well as unknown field types. A falsy default like `0` or `false` is kept
  content[keyPath] = dynamicValue ?? defaultValue ?? '';
};

/**
 * Get the default values for the given fields. If dynamic default values are given, these values
 * take precedence over static default values defined with the CMS configuration.
 * @param {object} args Arguments.
 * @param {Field[]} args.fields Field list of a collection.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale of the entry draft.
 * @param {Record<string, string>} [args.dynamicValues] Dynamic default values.
 * @param {boolean} [args.allowUnset] Whether an optional field without a default value can be left
 * out. See {@link isFieldUnsettable}.
 * @returns {FlattenedEntryContent} Flattened entry content for creating a new draft content or
 * adding a new list item.
 */
export const getDefaultValues = ({
  fields,
  locale,
  defaultLocale,
  dynamicValues = {},
  allowUnset = true,
}) => {
  /** @type {FlattenedEntryContent} */
  const content = {};

  fields.forEach((fieldConfig) => {
    populateDefaultValue({
      content,
      keyPath: fieldConfig.name,
      fieldConfig,
      locale,
      defaultLocale,
      dynamicValues,
      allowUnset,
    });
  });

  return content;
};
