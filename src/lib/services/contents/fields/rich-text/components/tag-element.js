/**
 * Reading and writing a single element, written as a tag of a syntax, as the field values of an
 * editor component: each field is an attribute, while the `children` field, if any, is the content
 * between the tags.
 */

import { findSyntaxTokens } from '@sveltia/ui';
import equal from 'fast-deep-equal';

import { convertExpandedValues } from '$lib/services/contents/fields/expanded';
import {
  readTag,
  reportSyntaxError,
} from '$lib/services/contents/fields/rich-text/components/syntax-calls';
import {
  canHoldValue,
  getAttributeValue,
} from '$lib/services/contents/fields/rich-text/components/tag-attributes';
import { getTagRules } from '$lib/services/contents/fields/rich-text/components/tag-rules';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { SyntaxToken } from '$lib/types/private';
 * @import { EditorComponentDefinition, Field, TagComponentOptions } from '$lib/types/public';
 */

/**
 * Component as it’s needed to read and write an element.
 * @typedef {{ tag: TagComponentOptions, fields: EditorComponentDefinition['fields'] }} TagComponent
 */

/**
 * Parts of an element.
 * @typedef {object} TagElement
 * @property {Record<string, any>} attributes Attribute values.
 * @property {string | undefined} children Content between the tags, or `undefined` if the element
 * is self-closing.
 * @property {string | undefined} variant Variant of the tag, if the syntax has any.
 */

/**
 * Name of the field holding the content between the tags.
 */
export const CHILDREN_FIELD_NAME = 'children';

/**
 * Get the name of the attribute a field is written as: a number for a field listed in the
 * `positional` option, as the syntax names a parameter without a name, otherwise the name of the
 * field.
 * @param {Field} field Field.
 * @param {string[]} [positional] Names of the fields written without a name.
 * @returns {string} Attribute name.
 */
const getAttributeName = ({ name }, positional = []) => {
  const position = positional.indexOf(name);

  return position === -1 ? name : String(position);
};

/**
 * Get the fields that are written as attributes, which are all but the content.
 * @param {Field[]} fields Fields of the component.
 * @returns {Field[]} Fields.
 */
const getAttributeFields = (fields) => fields.filter(({ name }) => name !== CHILDREN_FIELD_NAME);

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
 * Check if any of the given syntax has a string over lines.
 * @param {string} content Content between the tags.
 * @param {SyntaxToken[]} tokens Syntax in the content.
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
 * @param {TextEditorSyntax} syntax Syntax.
 * @returns {string | undefined} Markdown, or `undefined` if it’s not the same as the content.
 */
export const readContent = (content, syntax) => {
  const children = dedent(content);
  const { tokens, errorIndex } = findSyntaxTokens(content, syntax);

  return errorIndex !== undefined ||
    (!content.includes(children) && hasMultilineString(content, tokens))
    ? undefined
    : children;
};

/**
 * Read an element.
 * @param {string} source Source of the element.
 * @param {TagComponent} component Component.
 * @param {TextEditorSyntax} syntax Syntax.
 * @returns {TagElement | undefined} Element, or `undefined` if it can’t be edited with the fields
 * of the component without losing anything.
 */
const readElement = (source, { tag: { name, inline, variant, positional }, fields }, syntax) => {
  const tag = readTag(source, syntax);
  // A component without the `variant` option only reads a tag without one, so it’s not lost
  const attributes = tag?.name === name && (variant || !tag.variant) ? tag.attributes : undefined;

  const fieldNames = new Map(
    getAttributeFields(fields).map((field) => [getAttributeName(field, positional), field.name]),
  );

  if (
    !tag ||
    !attributes ||
    // A field that’s missing would lose the attribute
    !Object.keys(attributes).every((key) => fieldNames.has(key))
  ) {
    return undefined;
  }

  const values = Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [fieldNames.get(key), value]),
  );

  if (tag.kind === 'self-closing') {
    return { attributes: values, children: undefined, variant: tag.variant };
  }

  const content = tag.content ?? '';

  if (
    // Anything else in the closing tag would be hidden in the form
    !getTagRules(syntax.name).hasPlainClosingTag(source, name) ||
    !fields.some((field) => field.name === CHILDREN_FIELD_NAME) ||
    // The tags of a block are on lines of their own. Text on the same line isn’t a paragraph,
    // unlike in the output below
    (!inline && content && !/^[ \t]*\n(?:[^]*\n)?[ \t]*$/.test(content))
  ) {
    return undefined;
  }

  if (inline) {
    return { attributes: values, children: content, variant: tag.variant };
  }

  const children = readContent(content, syntax);

  return children === undefined
    ? undefined
    : { attributes: values, children, variant: tag.variant };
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
 * Get the value written for an empty parameter without a name that comes before one with a value,
 * which would take its position otherwise.
 * @param {Field} field Field.
 * @returns {any} Value.
 */
const getEmptyValue = (field) => {
  const { widget = 'string', multiple = false } = /** @type {Record<string, any>} */ (field);

  if (widget === 'list' || multiple) {
    return [];
  }

  // The value has to be one the field reads back; see `canHoldValue()`
  return ['', 0, false, {}].find((value) => canHoldValue(field, value));
};

/**
 * Give a value to each empty parameter without a name that has one with a value after it.
 * @param {Record<string, any>} attributes Values, keyed by name or position. It’s changed.
 * @param {Field[]} fields Fields of the component.
 * @param {string[]} positional Names of the fields written without a name.
 */
const fillPositions = (attributes, fields, positional) => {
  const last = positional.findLastIndex((_name, index) => attributes[index] !== undefined);

  positional.slice(0, Math.max(last, 0)).forEach((name, index) => {
    attributes[index] ??= getEmptyValue(
      /** @type {Field} */ (fields.find((field) => field.name === name)),
    );
  });
};

/**
 * Write an element with the given field values.
 * @param {Record<string, any>} props Field values.
 * @param {TagComponent} component Component.
 * @param {TextEditorSyntax} syntax Syntax.
 * @param {string} [readVariant] Variant of the tag the values have been read from. A new tag takes
 * the one of the component.
 * @returns {string} Source.
 */
export const toTagElement = (
  props,
  { tag: { name, inline, variant: defaultVariant, positional }, fields },
  syntax,
  readVariant,
) => {
  const { tags } = /** @type {Required<TextEditorSyntax>} */ (syntax);
  const variant = readVariant || defaultVariant;

  const attributes = Object.fromEntries(
    getAttributeFields(fields).map((field) => [
      getAttributeName(field, positional),
      getAttributeValue(field, props[field.name]),
    ]),
  );

  fillPositions(attributes, fields, positional ?? []);

  const value = props[CHILDREN_FIELD_NAME];
  let text = typeof value === 'string' ? value.trim() : '';

  if (!text || !fields.some((field) => field.name === CHILDREN_FIELD_NAME)) {
    return tags.write({ name, attributes, variant });
  }

  if (inline) {
    text = text.replace(/\s*\n\s*/g, ' ');
  }

  if (hasPlainTextChildren(fields)) {
    text = tags.escapeContent?.(text, { inline: /** @type {boolean} */ (inline) }) ?? text;
  }

  return tags.write({ name, attributes, children: text, inline, variant });
};

/**
 * Read the field values from an element. See {@link fromTagElement}.
 * @param {string} source Source of the element.
 * @param {TagComponent} component Component.
 * @param {TextEditorSyntax} syntax Syntax.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if the element can’t be edited
 * with the fields.
 */
const readValues = (source, component, syntax) => {
  const { fields } = component;
  const element = readElement(source, component, syntax);

  if (!element) {
    return undefined;
  }

  const { attributes, children, variant } = element;

  if (
    !fields.every(
      (field) => !(field.name in attributes) || canHoldValue(field, attributes[field.name]),
    ) ||
    // An image or date within a list or object that’s a string would be converted to an object
    !equal(convertExpandedValues(attributes, fields), attributes)
  ) {
    return undefined;
  }

  const props = {
    ...attributes,
    ...(children
      ? {
          children: hasPlainTextChildren(fields)
            ? (syntax.tags?.unescapeContent?.(children) ?? children)
            : children,
        }
      : {}),
  };

  const newElement = readElement(
    toTagElement(props, component, syntax, variant),
    component,
    syntax,
  );

  return equal(newElement?.attributes, attributes) &&
    (newElement?.children ?? '') === (children ?? '')
    ? props
    : undefined;
};

/**
 * Get the field values from an element. An element that wouldn’t be written back with the same
 * attributes and content isn’t an instance of the component, so it’s left as code. So is one that
 * a function of the syntax throws an error on, which would otherwise break the whole field.
 * @param {string} source Source of the element.
 * @param {TagComponent} component Component.
 * @param {TextEditorSyntax} syntax Syntax.
 * @returns {Record<string, any> | undefined} Values, or `undefined` if the element can’t be edited
 * with the fields.
 */
export const fromTagElement = (source, component, syntax) => {
  try {
    return readValues(source, component, syntax);
  } catch (ex) {
    reportSyntaxError(syntax, 'tags', ex);

    return undefined;
  }
};

/**
 * Read the tag at the start of the given text.
 * @param {string} text Text.
 * @param {TextEditorSyntax} syntax Syntax.
 * @returns {{ text: string, kind: string | undefined } | undefined} Source and kind of the tag.
 */
const readOpeningTag = (text, syntax) => {
  const [token] = findSyntaxTokens(text, syntax).tokens;

  return token?.start === 0 && token.type === 'tag'
    ? { text: text.slice(0, token.end), kind: token.kind }
    : undefined;
};

/**
 * Keep what the author has written in an element that’s being saved: the whole source if the values
 * haven’t changed, or else the opening tag if the attributes haven’t.
 * @param {object} args Arguments.
 * @param {string} args.output Element written from the current values.
 * @param {string} args.source Source the element has been read from.
 * @param {string} args.rewritten Element written from the values in the source.
 * @param {TextEditorSyntax} args.syntax Syntax.
 * @returns {string} Source.
 */
export const restoreSource = ({ output, source, rewritten, syntax }) => {
  if (output === rewritten) {
    return source;
  }

  const [outputTag, rewrittenTag, sourceTag] = [output, rewritten, source].map((text) =>
    readOpeningTag(text, syntax),
  );

  if (!outputTag || !rewrittenTag || !sourceTag) {
    return output;
  }

  const rest = output.slice(outputTag.text.length);

  if (outputTag.text === rewrittenTag.text && outputTag.kind === sourceTag.kind) {
    return `${sourceTag.text}${rest}`;
  }

  // Content has been added to an empty element, or removed from it
  const tag = getTagRules(syntax.name).reopenTag({
    sourceTag: sourceTag.text,
    outputTag: outputTag.text,
    rewrittenTag: rewrittenTag.text,
    isSelfClosing: outputTag.kind === 'self-closing',
  });

  return tag === undefined ? output : `${tag}${rest}`;
};
