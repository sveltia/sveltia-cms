import { getGeneralTagValue, handleUuidTag } from '$lib/services/common/template/general';
import { processNestedTemplates } from '$lib/services/common/template/nested';
import { replaceTemplateTags } from '$lib/services/common/template/tags';
import { applyTransformations, parseTransformations } from '$lib/services/common/transformations';
import { user } from '$lib/services/user/account.svelte';

/**
 * @import { GetDefaultValueMapFuncArgs, User } from '$lib/types/private';
 * @import { FieldKeyPath, HiddenField } from '$lib/types/public';
 */

/**
 * Replace a template tag with its corresponding value based on the provided context.
 * @param {string} tag The template tag to replace.
 * @param {object} context The context for replacement.
 * @param {string} context.locale The current locale.
 * @param {User} context.account The current user account.
 * @param {Date} context.date The current time.
 * @returns {string} The replaced value for the template tag.
 */
const replaceTemplateTag = (tag, context) =>
  getGeneralTagValue(tag, context) ?? handleUuidTag(tag) ?? '';

/**
 * Resolve a template tag of a default value, transformations included.
 * @param {string} placeholder Tag content, e.g. `author-name | upper`.
 * @param {object} context The context for replacement. See {@link replaceTemplateTag}.
 * @param {string} context.locale The current locale.
 * @param {User} context.account The current user account.
 * @param {Date} context.date The current time.
 * @returns {string} Resolved value.
 */
export const resolvePlaceholder = (placeholder, context) => {
  const { value: tag, transformations: parsedTransformations } = parseTransformations(placeholder);
  const val = replaceTemplateTag(tag, context);

  // Resolve the tags in the transformation arguments, e.g. `default('{{author-login}}')`
  const transformations = processNestedTemplates(parsedTransformations, (nested) =>
    resolvePlaceholder(nested, context),
  );

  if (transformations.length) {
    return applyTransformations({ value: val, transformations, locale: context.locale });
  }

  return val;
};

/**
 * Get the default value for a Hidden field.
 * @param {GetDefaultValueMapFuncArgs} args Arguments.
 * @returns {any} Default value.
 */
const getDefaultValue = ({ fieldConfig, locale, dynamicValue }) => {
  const { default: defaultValue } = /** @type {HiddenField} */ (fieldConfig);
  const value = dynamicValue ?? defaultValue;

  if (typeof value !== 'string') {
    return value;
  }

  const context = { locale, account: /** @type {User} */ (user.account), date: new Date() };

  return replaceTemplateTags(value, (_match, placeholder) =>
    resolvePlaceholder(placeholder, context),
  );
};

/**
 * Get the default value map for a Hidden field.
 * @param {GetDefaultValueMapFuncArgs} args Arguments.
 * @returns {Record<FieldKeyPath, any>} Default value map.
 */
export const getDefaultValueMap = (args) => ({ [args.keyPath]: getDefaultValue(args) });
