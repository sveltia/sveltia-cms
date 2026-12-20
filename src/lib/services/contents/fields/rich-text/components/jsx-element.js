/**
 * Reading and writing a single JSX element as the field values of an editor component: each field
 * is an attribute, while the `children` field, if any, is the content between the tags.
 */

import { findMdxTokens } from '@sveltia/ui';
import equal from 'fast-deep-equal';

import { convertImageValues } from '$lib/services/contents/fields/image/convert';
import {
  canHoldValue,
  readAttributes,
  readSyntax,
  writeAttribute,
} from '$lib/services/contents/fields/rich-text/components/jsx-attributes';
import {
  escapeText,
  unescapeText,
} from '$lib/services/contents/fields/rich-text/components/jsx-text';

/**
 * @import { MdxToken } from '$lib/types/private';
 * @import { Field, JsxEditorComponentDefinition } from '$lib/types/public';
 */

/**
 * Component as it’s needed to read and write an element.
 * @typedef {Pick<JsxEditorComponentDefinition, 'jsx' | 'fields'>} JsxComponent
 */

/**
 * Parts of an element.
 * @typedef {object} JsxElement
 * @property {Record<string, any>} attributes Attribute values.
 * @property {string | undefined} children Content between the tags, or `undefined` if the element
 * is self-closing.
 */

/**
 * Name of the field holding the content between the tags.
 */
export const CHILDREN_FIELD_NAME = 'children';

/**
 * Remove the blank lines around the content of a block element, and the indentation all of its
 * lines have.
 * @param {string} content Content between the tags.
 * @returns {string} Content.
 */
const dedent = (content) => {
  const lines = content
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd()
    .split('\n');

  const indent = Math.min(
    ...lines.filter((line) => line.trim()).map((line) => line.search(/[^ \t]/)),
  );

  return indent > 0 && Number.isFinite(indent)
    ? lines.map((line) => line.slice(indent)).join('\n')
    : lines.join('\n');
};

/**
 * Check if any of the given MDX syntax has a string over lines.
 * @param {string} content Content between the tags.
 * @param {MdxToken[]} tokens MDX syntax in the content.
 * @returns {boolean} Result.
 */
const hasMultilineString = (content, tokens) =>
  tokens.some(({ start, end }) =>
    (content.slice(start, end).match(/"[^"]*"|'[^']*'|`[^`]*`/g) ?? []).some((string) =>
      string.includes('\n'),
    ),
  );

/**
 * Read the content between the tags of a block element. The content can’t be restored if removing
 * the indentation changes a string over lines, or if it has syntax that can’t be read.
 * @param {string} content Content.
 * @returns {string | undefined} Markdown, or `undefined` if it’s not the same as the content.
 */
export const readContent = (content) => {
  const children = dedent(content);
  const { tokens, errorIndex } = findMdxTokens(content);

  return errorIndex !== undefined ||
    (!content.includes(children) && hasMultilineString(content, tokens))
    ? undefined
    : children;
};

/**
 * Read an element.
 * @param {string} source Source of the element.
 * @param {JsxComponent} component Component.
 * @returns {JsxElement | undefined} Element, or `undefined` if it can’t be edited with the fields
 * of the component without losing anything.
 */
const readElement = (source, { jsx: { name, inline }, fields }) => {
  const tag = readSyntax(source);
  const attributes = tag ? readAttributes(tag, name) : undefined;

  if (
    !tag ||
    !attributes ||
    // A field that’s missing would lose the attribute
    !Object.keys(attributes).every(
      (key) => key !== CHILDREN_FIELD_NAME && fields.some((field) => field.name === key),
    )
  ) {
    return undefined;
  }

  if (tag === source) {
    return { attributes, children: undefined };
  }

  const closingIndex = source.lastIndexOf('</');
  const content = source.slice(tag.length, closingIndex);

  if (
    // Anything else in the closing tag, like a comment, would be hidden in the form
    !new RegExp(`^</\\s*${name.replaceAll('$', '\\$').replaceAll('.', '\\.')}\\s*>$`).test(
      source.slice(closingIndex),
    ) ||
    !fields.some((field) => field.name === CHILDREN_FIELD_NAME) ||
    // The tags of a block are on lines of their own. Text on the same line isn’t a paragraph,
    // unlike in the output below
    (!inline && content && !/^[ \t]*\n(?:[^]*\n)?[ \t]*$/.test(content))
  ) {
    return undefined;
  }

  if (inline) {
    return { attributes, children: content };
  }

  const children = readContent(content);

  return children === undefined ? undefined : { attributes, children };
};

/**
 * Check if the content between the tags is edited as plain text rather than Markdown.
 * @param {Field[]} fields Fields of the component.
 * @returns {boolean} Result.
 */
const hasPlainTextChildren = (fields) =>
  !['richtext', 'markdown'].includes(
    fields.find(({ name }) => name === CHILDREN_FIELD_NAME)?.widget ?? 'string',
  );

/**
 * Write an element with the given field values.
 * @param {Record<string, any>} props Field values.
 * @param {JsxComponent} component Component.
 * @returns {string} Source.
 */
export const toJsxElement = (props, { jsx: { name, inline }, fields }) => {
  const attributes = fields
    .filter((field) => field.name !== CHILDREN_FIELD_NAME)
    .map((field) => writeAttribute(field, props[field.name]))
    .join('');

  const value = props[CHILDREN_FIELD_NAME];
  let text = typeof value === 'string' ? value.trim() : '';

  if (!text || !fields.some((field) => field.name === CHILDREN_FIELD_NAME)) {
    return `<${name}${attributes} />`;
  }

  if (inline) {
    text = text.replace(/\s*\n\s*/g, ' ');
  }

  if (hasPlainTextChildren(fields)) {
    text = escapeText(text, { inline });
  }

  return inline
    ? `<${name}${attributes}>${text}</${name}>`
    : `<${name}${attributes}>\n\n${text}\n\n</${name}>`;
};

/**
 * Get the field values from an element. An element that wouldn’t be written back with the same
 * attributes and content isn’t an instance of the component, so it’s left as code.
 * @param {string} source Source of the element.
 * @param {JsxComponent} component Component.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if the element can’t be edited
 * with the fields.
 */
export const fromJsxElement = (source, component) => {
  const { fields } = component;
  const element = readElement(source, component);

  if (!element) {
    return undefined;
  }

  const { attributes, children } = element;

  if (
    !fields.every(
      (field) => !(field.name in attributes) || canHoldValue(field, attributes[field.name]),
    ) ||
    // An image within a list or object that’s a string would be converted to an object
    !equal(convertImageValues(attributes, fields), attributes)
  ) {
    return undefined;
  }

  const props = {
    ...attributes,
    ...(children
      ? { children: hasPlainTextChildren(fields) ? unescapeText(children) : children }
      : {}),
  };

  const newElement = readElement(toJsxElement(props, component), component);

  return equal(newElement?.attributes, attributes) &&
    (newElement?.children ?? '') === (children ?? '')
    ? props
    : undefined;
};

/**
 * Check if the given tag is self-closing.
 * @param {string} tag Source of the tag.
 * @returns {boolean} Result.
 */
const isSelfClosing = (tag) => /\/\s*>$/.test(tag);
/**
 * Remove the end of a tag, which is `>` or `/>`, leaving the name and attributes.
 * @param {string} tag Source of the tag.
 * @returns {string} Rest of the tag.
 */
const removeTagEnd = (tag) => tag.replace(/\/?\s*>$/, '').trimEnd();

/**
 * Keep what the author has written in an element that’s being saved: the whole source if the values
 * haven’t changed, or else the name and attributes of the opening tag if those haven’t.
 * @param {object} args Arguments.
 * @param {string} args.output Element written from the current values.
 * @param {string} args.source Source the element has been read from.
 * @param {string} args.rewritten Element written from the values in the source.
 * @returns {string} Source.
 */
export const restoreSource = ({ output, source, rewritten }) => {
  if (output === rewritten) {
    return source;
  }

  const [outputTag, rewrittenTag, sourceTag] = [output, rewritten, source].map(readSyntax);

  if (
    !outputTag ||
    !rewrittenTag ||
    !sourceTag ||
    removeTagEnd(outputTag) !== removeTagEnd(rewrittenTag)
  ) {
    return output;
  }

  const rest = output.slice(outputTag.length);
  const selfClosing = isSelfClosing(outputTag);

  if (selfClosing === isSelfClosing(sourceTag)) {
    return `${sourceTag}${rest}`;
  }

  // Content has been added to an empty element, or removed from it
  return `${removeTagEnd(sourceTag)}${selfClosing ? ' />' : '>'}${rest}`;
};
