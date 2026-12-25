import { isObject } from '@sveltia/utils/object';

import { addMessage } from '$lib/services/config/parser/utils/validator';
import { isAutoFilledField } from '$lib/services/contents/fields/auto-filled';
import { getDateTimeProperty } from '$lib/services/contents/fields/date-time/properties';
import { getImageProperty } from '$lib/services/contents/fields/image/properties';

/**
 * @import { FieldParserArgs } from '$lib/types/private';
 * @import { MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * Check whether a field can’t be left unset, regardless of the `required` option and the global
 * output options. This mirrors `isFieldUnsettable()` in the content service.
 * @param {FieldParserArgs} args Arguments.
 * @returns {boolean} Result.
 */
const isAlwaysSet = ({ config, context, isSingleSubField }) => {
  const {
    widget: fieldType = 'string',
    _seoProperty: seoProperty,
    _seoFields: seoFields,
    _omitEmpty: omitEmpty,
  } = /** @type {Record<string, any>} */ (config);

  return (
    isAutoFilledField(config) ||
    // An item of a list can only be removed
    !!isSingleSubField ||
    // The values of an editor component are stored in the text of a rich text field
    context.componentName !== undefined ||
    getImageProperty(config) !== undefined ||
    getDateTimeProperty(config) !== undefined ||
    seoProperty !== undefined ||
    // An ordinary field in an SEO field leaves an empty value out of the output, except a boolean.
    // The SEO field as a whole, which is marked the same way, can be left unset
    (!!omitEmpty && !seoFields && fieldType !== 'boolean')
  );
};

/**
 * Check the `image_fields` option of a RichText or Markdown field, which can also come from the
 * field defaults. The properties of the built-in image component aren’t parsed as fields, so
 * they’re checked here.
 * @param {FieldParserArgs} args Arguments.
 */
const checkImageComponentProperties = ({ config, context, collectors }) => {
  const { widget: fieldType } = config;

  if (fieldType !== 'richtext' && fieldType !== 'markdown') {
    return;
  }

  const { image_fields: items = context.cmsConfig?.field_defaults?.richtext?.image_fields } =
    /** @type {MarkdownField | RichTextField} */ (config);

  if (
    Array.isArray(items) &&
    items.some((item) => isObject(item) && /** @type {any} */ (item).on_demand === true)
  ) {
    addMessage({ strKey: 'on_demand_unsupported', context, collectors });
  }
};

/**
 * Check the `on_demand` option, which only works with a field that can be left unset. A value of
 * another type is reported against the JSON schema.
 * @param {FieldParserArgs} args Arguments.
 */
export const checkOnDemandOption = (args) => {
  const { config, context, collectors } = args;
  const { on_demand: onDemand, required = true } = /** @type {Record<string, any>} */ (config);

  checkImageComponentProperties(args);

  if (onDemand !== true) {
    return;
  }

  /** @type {string | undefined} */
  let strKey;

  if (isAlwaysSet(args)) {
    strKey = 'on_demand_unsupported';
  } else if (required !== false && !Array.isArray(required)) {
    // A field that’s only required in some locales is optional in the others
    strKey = 'on_demand_required';
  } else if (context.cmsConfig?.output?.unset_optional_fields !== true) {
    strKey = 'on_demand_without_unset';
  }

  if (strKey) {
    addMessage({ strKey, context, collectors });
  }
};
