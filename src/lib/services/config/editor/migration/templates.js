/**
 * Rewrite the field names in an option value: a key path, or a template whose tags refer to fields.
 * Everything else is kept as it’s written.
 */

import { FIELD_TAG_PREFIX_REGEX } from '$lib/services/common/template/constants';
import { replaceTemplateTags } from '$lib/services/common/template/tags';
import { stripFieldTagPrefix } from '$lib/services/common/template/utils';

/**
 * Function giving the key path to write for a key path referring to a field.
 * @typedef {(keyPath: string) => string} MapKeyPath
 */

/**
 * @typedef {object} RewriteOptions
 * @property {string[]} [specials] Names that don’t refer to a field, unless given with the
 * `fields.` prefix.
 * @property {boolean} [prefixedOnly] Whether only names with the `fields.` prefix refer to fields.
 */

/**
 * Rewrite a name, which refers to a field unless it’s a special one.
 * @param {string} name Name, with or without the `fields.` prefix.
 * @param {MapKeyPath} map Function giving the new key path.
 * @param {RewriteOptions} options Options.
 * @returns {string} New name. A new name that would be taken for a special one gets the prefix.
 */
export const rewriteKeyPath = (name, map, { specials = [], prefixedOnly = false } = {}) => {
  const prefixed = FIELD_TAG_PREFIX_REGEX.test(name);

  if (!name || (!prefixed && (prefixedOnly || specials.includes(name)))) {
    return name;
  }

  const keyPath = stripFieldTagPrefix(name);
  const result = map(keyPath);

  if (result === keyPath) {
    return name;
  }

  return prefixed || specials.includes(result) ? `fields.${result}` : result;
};

/**
 * Rewrite the content of a template tag, along with the tags nested in its transformation
 * arguments, e.g. `default('{{title}}')`.
 * @param {string} content Content of the tag.
 * @param {MapKeyPath} map Function giving the new key path.
 * @param {RewriteOptions} options Options.
 * @returns {string} New content.
 */
const rewriteContent = (content, map, options) => {
  const [, space, name, rest] = /** @type {RegExpMatchArray} */ (
    content.match(/^(\s*)([^|]*?)(\s*(?:\|[\s\S]*)?)$/)
  );

  return `${space}${rewriteKeyPath(name, map, options)}${replaceTemplateTags(
    rest,
    (_match, inner) => `{{${rewriteContent(inner, map, options)}}}`,
    { unescape: false },
  )}`;
};

/**
 * Rewrite the tags of a template.
 * @param {string} template Template.
 * @param {MapKeyPath} map Function giving the new key path.
 * @param {RewriteOptions} [options] Options.
 * @returns {string} New template.
 */
export const rewriteTemplate = (template, map, options = {}) =>
  replaceTemplateTags(
    template,
    (_match, content) => `{{${rewriteContent(content, map, options)}}}`,
    {
      unescape: false,
    },
  );
