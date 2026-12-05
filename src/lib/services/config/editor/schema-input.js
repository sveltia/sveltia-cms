import { unique } from '@sveltia/utils/array';
import { isObject } from '@sveltia/utils/object';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';

/**
 * An option of the configuration that the configuration editor offers a simple input for, as its
 * value is a single string, number or boolean.
 * @typedef {object} SchemaFormOption
 * @property {string} key Property name, e.g. `site_url`.
 * @property {boolean} required Whether the object has to have the option, like the `name` of a
 * field.
 * @property {'string' | 'number' | 'boolean' | 'select' | 'strings' | 'object' | 'choice'} kind
 * Kind of input: a text input, a number input, a list to choose from, which offers `true` and
 * `false` for a boolean, see {@link getSelectValues}, a multi-line text input for a list of
 * strings, one per line, a form of its own for an object, or a list to choose from that also
 * offers an object, which then gets a form of its own, like the `i18n` option of a collection,
 * which is `true`, `false` or an object.
 * @property {string[]} [values] Values to choose from. `select` and `choice` only. A boolean is
 * offered as `true` and `false`.
 * @property {boolean} [integer] Whether the number has to be an integer. `number` only.
 * @property {string} [definition] Name of the definition describing the object in the JSON schema.
 * `object` and `choice` only, and optional for `choice`.
 * @property {boolean} [text] Whether any text can be entered as well, like the template the `slug`
 * option of a collection takes along with an object. `choice` only.
 * @property {boolean} [list] Whether a list of strings can be entered as well, one per line, like
 * the field names the `thumbnail` option of a collection takes along with a single one. `choice`
 * only.
 */

/**
 * @typedef {Pick<
 * SchemaFormOption, 'kind' | 'values' | 'integer' | 'definition' | 'text' | 'list'
 * >} SchemaFormInput
 */

/**
 * Resolve a reference to a definition in the JSON schema.
 * @param {Record<string, any>} schema Schema, which may be a reference.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {Record<string, any> | undefined} Schema the reference points to, or the schema itself.
 */
const resolveSchema = (schema, definitions) =>
  typeof schema?.$ref === 'string'
    ? definitions[schema.$ref.replace('#/definitions/', '')]
    : schema;

/**
 * Check if a schema describes a list whose items can be strings.
 * @param {Record<string, any> | undefined} schema Schema, already resolved.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {boolean} Result. A tuple, whose `items` is an array, is not such a list.
 */
const isStringListSchema = (schema, definitions) => {
  if (schema?.type !== 'array' || !schema.items || Array.isArray(schema.items)) {
    return false;
  }

  const itemType = resolveSchema(schema.items, definitions)?.type;

  return itemType === 'string' || (Array.isArray(itemType) && itemType.includes('string'));
};

/**
 * Check if a schema refers to a definition describing an object, which can get a form of its own.
 * @param {Record<string, any>} schema Schema.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {schema is { $ref: string }} Result.
 */
const isObjectDefinition = (schema, definitions) => {
  const resolved = resolveSchema(schema, definitions);

  return (
    typeof schema?.$ref === 'string' && resolved?.type === 'object' && isObject(resolved.properties)
  );
};

/**
 * Get the definition name a reference points to.
 * @param {{ $ref: string }} schema Reference.
 * @returns {string} Definition name.
 */
const getDefinitionName = (schema) => schema.$ref.replace('#/definitions/', '');

/**
 * Get the values to choose from, other than an object, for an option that can be one of several
 * kinds of values.
 * @param {Record<string, any>[]} schemas Schemas of the values.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {{ values: string[], text: boolean, list: boolean } | undefined} Values, booleans as
 * `true` and `false`, and whether any text, or a list of strings, can be entered, or `undefined`
 * if any of the schemas isn’t a boolean, a string to choose, any text or a list of strings.
 */
const getChoiceValues = (schemas, definitions) => {
  /** @type {string[][]} */
  const lists = [];
  let text = false;
  let list = false;

  const valid = schemas.every((schema) => {
    const resolved = resolveSchema(schema, definitions);

    if (resolved?.type === 'string' && !('const' in resolved) && !('enum' in resolved)) {
      text = true;

      return true;
    }

    if (isStringListSchema(resolved, definitions)) {
      list = true;

      return true;
    }

    if (resolved?.type === 'boolean') {
      lists.push('const' in resolved ? [String(resolved.const)] : ['true', 'false']);

      return true;
    }

    // eslint-disable-next-line no-use-before-define
    const input = getSchemaInput(schema, definitions);

    if (input?.kind === 'select') {
      lists.push(/** @type {string[]} */ (input.values));

      return true;
    }

    return false;
  });

  return valid ? { values: unique(lists.flat()), text, list } : undefined;
};

/**
 * Get the input to offer for a value described by the given schema.
 * @param {Record<string, any>} schema Schema of the value.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {SchemaFormInput | undefined} Input, or `undefined` if the value isn’t a single string,
 * number or boolean, or may be more than one of them, which the editor doesn’t handle yet.
 */
export const getSchemaInput = (schema, definitions) => {
  const resolved = resolveSchema(schema, definitions);

  if (!resolved) {
    return undefined;
  }

  if (Array.isArray(resolved.enum)) {
    return resolved.enum.every((value) => typeof value === 'string')
      ? { kind: 'select', values: resolved.enum }
      : undefined;
  }

  if ('const' in resolved) {
    // An empty string is the same as leaving the option out
    if (resolved.const === '') {
      return { kind: 'select', values: [] };
    }

    return typeof resolved.const === 'string'
      ? { kind: 'select', values: [resolved.const] }
      : undefined;
  }

  // A list of strings, or a choice between lists of which one takes strings, like the `options`
  // of a Select field, which can also be a list of objects
  if (
    isStringListSchema(resolved, definitions) ||
    (Array.isArray(resolved.anyOf) &&
      resolved.anyOf.every((item) => resolveSchema(item, definitions)?.type === 'array') &&
      resolved.anyOf.some((item) =>
        isStringListSchema(resolveSchema(item, definitions), definitions),
      ))
  ) {
    return { kind: 'strings' };
  }

  // A choice of values, any text or an object, like `true`, `false` or the options of a
  // collection’s i18n, or a template or the options of a collection’s slug
  if (Array.isArray(resolved.anyOf) && resolved.anyOf.length > 1) {
    /** @type {Record<string, any>[]} */
    const branches = resolved.anyOf;
    /** @type {{ $ref: string }[]} */
    const objects = branches.filter((item) => isObjectDefinition(item, definitions));

    const choice = getChoiceValues(
      branches.filter((item) => !objects.includes(/** @type {any} */ (item))),
      definitions,
    );

    if (choice && objects.length <= 1 && (objects.length || choice.text || choice.list)) {
      // Text of more than one form, like a pattern that is also a regular expression
      if (!objects.length && !choice.values.length && !choice.list) {
        return { kind: 'string' };
      }

      return {
        kind: 'choice',
        values: choice.values,
        ...(choice.text ? { text: true } : {}),
        ...(choice.list ? { list: true } : {}),
        ...(objects.length ? { definition: getDefinitionName(objects[0]) } : {}),
      };
    }
  }

  if (Array.isArray(resolved.anyOf)) {
    const inputs = resolved.anyOf.map((item) => getSchemaInput(item, definitions));

    return inputs.every((input) => input?.kind === 'select')
      ? {
          kind: 'select',
          values: unique(inputs.flatMap((input) => /** @type {string[]} */ (input?.values))),
        }
      : undefined;
  }

  // An object described by a definition of its own, like the `i18n` options, gets a form of its own
  if (isObjectDefinition(schema, definitions)) {
    return { kind: 'object', definition: getDefinitionName(schema) };
  }

  if (resolved.type === 'string') {
    return { kind: 'string' };
  }

  if (resolved.type === 'boolean') {
    return { kind: 'boolean' };
  }

  if (resolved.type === 'number' || resolved.type === 'integer') {
    return { kind: 'number', integer: resolved.type === 'integer' };
  }

  return undefined;
};

/**
 * Options listed first, as they identify the object, e.g. a collection, while the schema lists them
 * after the others.
 */
const LEADING_OPTIONS = ['name', 'label'];

/**
 * Get the position of an option among the {@link LEADING_OPTIONS}.
 * @param {string} key Option name.
 * @returns {number} Position, or the number of leading options if it’s not one of them, so the
 * others keep their order after them.
 */
const getLeadingIndex = (key) => {
  const index = LEADING_OPTIONS.indexOf(key);

  return index === -1 ? LEADING_OPTIONS.length : index;
};

/**
 * Get the options of an object in the configuration that the configuration editor offers a simple
 * input for, from the JSON schema bundled with the app, in the order the schema lists them, the
 * {@link LEADING_OPTIONS} first. The bundled schema has no descriptions, which would make it much
 * larger, so the options are shown by name.
 * @param {string} definitionName Name of the definition in the JSON schema, e.g. `CmsConfig` or
 * `EntryCollection`.
 * @param {object} [options] Options.
 * @param {string[]} [options.exclude] Property names to leave out.
 * @returns {SchemaFormOption[]} Options. Empty if the app was built without the schema.
 */
export const getSchemaFormOptions = (definitionName, { exclude = [] } = {}) => {
  const definitions = getRawConfigSchema()?.definitions ?? {};
  /** @type {Record<string, Record<string, any>>} */
  const properties = definitions[definitionName]?.properties ?? {};
  /** @type {string[]} */
  const required = definitions[definitionName]?.required ?? [];

  const entries = Object.entries(properties).sort(
    ([a], [b]) => getLeadingIndex(a) - getLeadingIndex(b),
  );

  return entries.flatMap(([key, schema]) => {
    if (exclude.includes(key)) {
      return [];
    }

    const input = getSchemaInput(schema, definitions);

    return input ? [{ key, required: required.includes(key), ...input }] : [];
  });
};

/**
 * Check if the form of an object would have anything to show.
 * @param {string} definitionName Name of the definition describing the object in the JSON schema.
 * @param {number} nesting How many more levels of forms the form can hold for objects of its own.
 * @returns {boolean} Whether it has an option other than an object, or an object whose own form
 * would have something to show.
 */
export const hasSchemaFormOptions = (definitionName, nesting) =>
  getSchemaFormOptions(definitionName).some(
    ({ kind, definition }) =>
      kind !== 'object' ||
      (nesting > 0 && hasSchemaFormOptions(/** @type {string} */ (definition), nesting - 1)),
  );
