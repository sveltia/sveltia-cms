/**
 * Reading and writing a single JSX element as the field values of an editor component: each field
 * is an attribute, while the `children` field, if any, is the content between the tags.
 */

import equal from 'fast-deep-equal';

import { convertImageValues } from '$lib/services/contents/fields/image/convert';
import {
  canHoldValue,
  readAttributes,
  readSyntax,
  writeAttribute,
} from '$lib/services/contents/fields/rich-text/components/jsx-attributes';
import { readContent } from '$lib/services/contents/fields/rich-text/components/jsx-content';
import {
  escapeText,
  unescapeText,
} from '$lib/services/contents/fields/rich-text/components/jsx-text';

/**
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

  const content = source.slice(tag.length, source.lastIndexOf('</'));

  if (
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
