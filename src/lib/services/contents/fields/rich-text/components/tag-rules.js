/**
 * What a tag of an editor component can be in each syntax: JSX is stricter than what a registered
 * syntax is assumed to be, whose own `tags` functions say what it can read and write.
 */

/**
 * Rules of the tags of a syntax.
 * @typedef {object} TagRules
 * @property {RegExp} nameRegex What the name of a tag matches.
 * @property {RegExp} attributeNameRegex What the name of an attribute matches.
 * @property {boolean} allowsPositional Whether a parameter can be written without a name.
 * @property {(source: string, name: string) => boolean} hasPlainClosingTag Function to check if
 * the closing tag of an element has nothing that a form would hide.
 * @property {(args: { sourceTag: string, outputTag: string, rewrittenTag: string,
 * isSelfClosing: boolean }) => string | undefined} reopenTag Function to keep the opening tag as
 * written when content has been added to an empty element, or removed from it, which changes the
 * end of the tag. `undefined` if it can’t be done.
 */

/**
 * Remove the end of a JSX tag, which is `>` or `/>`, leaving the name and attributes.
 * @param {string} tag Source of the tag.
 * @returns {string} Rest of the tag.
 */
const removeTagEnd = (tag) => tag.replace(/\/?\s*>$/, '').trimEnd();

/**
 * Rules of the JSX tags of MDX.
 * @type {TagRules}
 */
export const JSX_TAG_RULES = {
  nameRegex: /^[A-Za-z_$][\w$]*(?:[.:-][\w$]+)*$/,
  attributeNameRegex: /^[A-Za-z_$][\w$-]*(?::[\w$-]+)?$/,
  allowsPositional: false,
  /**
   * Check if the closing tag has nothing but the name, as a comment in it would be hidden.
   * @param {string} source Source of the element.
   * @param {string} name Name of the element.
   * @returns {boolean} Result.
   */
  hasPlainClosingTag: (source, name) =>
    new RegExp(`^</\\s*${name.replaceAll('$', '\\$').replaceAll('.', '\\.')}\\s*>$`).test(
      source.slice(source.lastIndexOf('</')),
    ),
  /**
   * Put the end the tag needs now after its name and attributes as written.
   * @param {Parameters<TagRules['reopenTag']>[0]} args Arguments.
   * @returns {string | undefined} Tag.
   */
  reopenTag: ({ sourceTag, outputTag, rewrittenTag, isSelfClosing }) =>
    removeTagEnd(outputTag) === removeTagEnd(rewrittenTag)
      ? `${removeTagEnd(sourceTag)}${isSelfClosing ? ' />' : '>'}`
      : undefined,
};

/**
 * Rules of the tags of a registered syntax.
 * @type {TagRules}
 */
export const DEFAULT_TAG_RULES = {
  nameRegex: /^\S+$/,
  attributeNameRegex: /^\S+$/,
  allowsPositional: true,
  /**
   * Leave the closing tag to the syntax.
   * @returns {boolean} Always `true`.
   */
  hasPlainClosingTag: () => true,
  /**
   * Don’t change the end of a tag, which the syntax can write in ways not known here.
   * @returns {undefined} Nothing.
   */
  reopenTag: () => undefined,
};

/**
 * Get the rules of the tags of the given syntax.
 * @param {string | undefined} syntaxName Syntax name.
 * @returns {TagRules} Rules.
 */
export const getTagRules = (syntaxName) =>
  syntaxName === 'mdx' ? JSX_TAG_RULES : DEFAULT_TAG_RULES;
