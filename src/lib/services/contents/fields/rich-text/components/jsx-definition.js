/**
 * Checking and preparing the definition of a component written as a JSX element when it’s
 * registered with the `CMS.registerEditorComponent()` API.
 */

import { isObject } from '@sveltia/utils/object';

import { assertDefinition, assertValid } from '$lib/services/api/validate';
import { isJsxComponent } from '$lib/services/contents/fields/rich-text/components/jsx';
import { CHILDREN_FIELD_NAME } from '$lib/services/contents/fields/rich-text/components/jsx-element';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import {
 * EditorComponentDefinition,
 * Field,
 * JsxEditorComponentDefinition,
 * } from '$lib/types/public';
 */

/**
 * Validate the `jsx` option of a component written as a JSX element, which is given in place of the
 * `pattern`, `fromBlock` and `toBlock` options.
 * @param {JsxEditorComponentDefinition} definition Component definition.
 */
const validateJsxOptions = (definition) => {
  const { jsx, pattern, fromBlock, toBlock } = /** @type {Record<string, any>} */ (definition);

  assertDefinition(isObject(jsx), 'jsx', 'an object');

  assertDefinition(
    typeof jsx.name === 'string' && /^[A-Za-z_$][\w$]*(?:[.:-][\w$]+)*$/.test(jsx.name),
    'jsx.name',
    'a JSX element name',
  );

  assertDefinition(
    jsx.import === undefined ||
      (isNonEmptyString(jsx.import) && /^import\b[^\n]+$/.test(jsx.import.trim())),
    'jsx.import',
    'an `import` statement on a single line',
  );

  assertDefinition(
    jsx.inline === undefined || typeof jsx.inline === 'boolean',
    'jsx.inline',
    'a boolean',
  );

  assertValid(
    [pattern, fromBlock, toBlock].every((option) => option === undefined),
    'The `definition.jsx` can’t be used with `definition.pattern`, `definition.fromBlock` or ' +
      '`definition.toBlock`',
  );
};

/**
 * Get the field holding the content of a component written as a JSX element.
 * @param {JsxEditorComponentDefinition} definition Component definition.
 * @returns {Field | undefined} Field, if any.
 */
const getChildrenField = ({ fields }) => fields.find(({ name }) => name === CHILDREN_FIELD_NAME);

/**
 * Validate the fields of a component written as a JSX element, each of which is an attribute with
 * the same name, or the content.
 * @param {JsxEditorComponentDefinition} definition Component definition.
 */
const validateJsxFields = (definition) => {
  const childrenField = getChildrenField(definition);

  assertValid(
    definition.fields.every(({ name }) => /^[A-Za-z_$][\w$-]*(?::[\w$-]+)?$/.test(name)),
    'The name of each field in `definition.fields` must be a valid JSX attribute name',
  );

  assertValid(
    !childrenField ||
      ['string', 'text', 'richtext', 'markdown'].includes(childrenField.widget ?? 'string'),
    'The `children` field in `definition.fields` must be a String, Text, RichText or Markdown ' +
      'field, as it holds the content of the JSX element',
  );
};

/**
 * Validate the `jsx` option and the fields of a component written as a JSX element.
 * @param {JsxEditorComponentDefinition} definition Component definition.
 */
export const validateJsxDefinition = (definition) => {
  validateJsxOptions(definition);
  validateJsxFields(definition);
};

/**
 * Limit the content of an inline component written as a JSX element to a single line, as a block
 * like a list can’t be within a line of text. Any other component is left as is.
 * @param {EditorComponentDefinition | JsxEditorComponentDefinition} definition Component
 * definition, modified in place.
 */
export const limitInlineContent = (definition) => {
  const childrenField =
    isJsxComponent(definition) && definition.jsx.inline ? getChildrenField(definition) : undefined;

  if (childrenField?.widget === 'richtext' || childrenField?.widget === 'markdown') {
    childrenField.multiline = false;
  }
};
