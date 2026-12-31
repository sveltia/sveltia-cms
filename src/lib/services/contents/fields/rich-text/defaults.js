import { cmsConfig } from '$lib/services/config';
import {
  isMdxField,
  sanitizeDynamicValue,
} from '$lib/services/contents/fields/rich-text/dynamic-value';

/**
 * @import { MarkdownField, RichTextField } from '$lib/types/public';
 * @import { GetDefaultValueMapFuncArgs } from '$lib/types/private';
 */

/**
 * Get the default value map for a RichText/Markdown field.
 * @param {GetDefaultValueMapFuncArgs} args Arguments.
 * @returns {Record<string, string>} Default value map.
 */
export const getDefaultValueMap = ({ fieldConfig, keyPath, dynamicValue }) => {
  const config = /** @type {MarkdownField | RichTextField} */ (fieldConfig);
  const { default: defaultValue = cmsConfig.current?.field_defaults?.richtext?.default } = config;

  const value =
    dynamicValue !== undefined
      ? sanitizeDynamicValue(dynamicValue, { isMdx: isMdxField(config, keyPath) })
      : defaultValue || '';

  return { [keyPath]: value };
};
