import { unique } from '@sveltia/utils/array';
import { isObject } from '@sveltia/utils/object';

import { getDefinitionName, getSchemaDefinitions } from '$lib/services/config/editor/schema';

/**
 * An option of the configuration that the configuration editor offers a simple input for, as its
 * value is a single string, number or boolean.
 * @typedef {object} SchemaFormOption
 * @property {string} key Property name, e.g. `site_url`.
 * @property {boolean} required Whether the object has to have the option, like the `name` of a
 * field.
 * @property {'string' | 'number' | 'boolean' | 'select' | 'strings' | 'object' | 'choice' |
 * 'properties'} kind
 * Kind of input: a text input, a number input, a list to choose from, which offers `true` and
 * `false` for a boolean, see {@link getSelectValues}, a multi-line text input for a list of
 * strings, one per line, a form of its own for an object, or a list to choose from that also
 * offers an object, which then gets a form of its own, like the `i18n` option of a collection,
 * which is `true`, `false` or an object, or a list of properties, each a name or an object, like
 * the `fields` option of an Image or SEO field.
 * @property {string[]} [values] Values to choose from. `select`, `choice` and `properties` only. A
 * boolean is offered as `true` and `false`.
 * @property {boolean} [integer] Whether the number has to be an integer. `number` only.
 * @property {string} [definition] Name of the definition describing the object in the JSON schema.
 * `object`, `choice` and `properties` only, and optional for `choice`.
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
  typeof schema?.$ref === 'string' ? definitions[getDefinitionName(schema.$ref)] : schema;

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
 * Check if a schema describes the `collections` option of a Relation field: a list whose items are
 * each a collection name or an object with options.
 * @param {Record<string, any>} schema Schema, already resolved.
 * @returns {boolean} Result.
 */
const isCollectionList = ({ type, items }) =>
  type === 'array' &&
  !!items?.anyOf?.some(
    (/** @type {Record<string, any>} */ item) =>
      item.$ref === '#/definitions/RelationFieldCollection',
  );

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
 * Get the input to offer for a list whose items are each one of the given names or an object with
 * options, like the properties of an image. The list of an SEO field can have fields as well, so
 * the object is told by its `property` option there.
 * @param {Record<string, any>} schema Schema, already resolved.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {SchemaFormInput | undefined} Input, or `undefined` if the schema isn’t such a list.
 */
const getPropertiesInput = ({ type, items }, definitions) => {
  const branches = type === 'array' ? items?.anyOf : undefined;

  if (!Array.isArray(branches) || branches.length < 2) {
    return undefined;
  }

  const [input] = branches
    // eslint-disable-next-line no-use-before-define
    .map((branch) => getSchemaInput(branch, definitions))
    .filter((branchInput) => branchInput?.kind === 'select');

  const options = branches.find(
    (branch) =>
      isObjectDefinition(branch, definitions) &&
      (branches.length === 2 ||
        'property' in
          /** @type {Record<string, any>} */ (resolveSchema(branch, definitions)).properties),
  );

  return input && options
    ? { kind: 'properties', values: input.values, definition: getDefinitionName(options.$ref) }
    : undefined;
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

  const propertiesInput = getPropertiesInput(resolved, definitions);

  if (propertiesInput) {
    return propertiesInput;
  }

  // A list of collections, each a name or an object with options. Only one of names can be edited:
  // a list with an object is left as it is
  if (isCollectionList(resolved)) {
    return { kind: 'strings' };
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
        ...(objects.length ? { definition: getDefinitionName(objects[0].$ref) } : {}),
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
    return { kind: 'object', definition: getDefinitionName(schema.$ref) };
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
 * Options of each definition, and whether each would have anything to show, keyed by the
 * definitions of the JSON schema they were found in, which don’t change once loaded, then by
 * definition name, see {@link getSchemaFormOptions} and {@link hasSchemaFormOptions}.
 * @type {WeakMap<Record<string, any>, { options: Map<string, SchemaFormOption[]>, nestable:
 * Map<string, boolean> }>}
 */
const cache = new WeakMap();

/**
 * Get the cache for the given definitions of the JSON schema.
 * @param {Record<string, any>} definitions Definitions.
 * @returns {{ options: Map<string, SchemaFormOption[]>, nestable: Map<string, boolean> }} Cache.
 */
const getCache = (definitions) => {
  let entry = cache.get(definitions);

  if (!entry) {
    entry = { options: new Map(), nestable: new Map() };
    cache.set(definitions, entry);
  }

  return entry;
};

/**
 * Get all the options of an object that the configuration editor offers a simple input for.
 * @param {string} definitionName Name of the definition in the JSON schema.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {SchemaFormOption[]} Options, shared between the calls, so they mustn’t be changed.
 */
const getAllSchemaFormOptions = (definitionName, definitions) => {
  const { options: cachedOptions } = getCache(definitions);
  const cached = cachedOptions.get(definitionName);

  if (cached) {
    return cached;
  }

  /** @type {Record<string, Record<string, any>>} */
  const properties = definitions[definitionName]?.properties ?? {};
  /** @type {string[]} */
  const required = definitions[definitionName]?.required ?? [];

  const entries = Object.entries(properties).sort(
    ([a], [b]) => getLeadingIndex(a) - getLeadingIndex(b),
  );

  const options = entries.flatMap(([key, schema]) => {
    const input = getSchemaInput(schema, definitions);

    return input ? [{ key, required: required.includes(key), ...input }] : [];
  });

  cachedOptions.set(definitionName, options);

  return options;
};

/**
 * Get the options of an object in the configuration that the configuration editor offers a simple
 * input for, from the JSON schema bundled with the app, in the order the schema lists them, the
 * {@link LEADING_OPTIONS} first. The bundled schema has no descriptions, which would make it much
 * larger, so the options are shown by name. They’re found once for each definition, as the schema
 * doesn’t change.
 * @param {string} definitionName Name of the definition in the JSON schema, e.g. `CmsConfig` or
 * `EntryCollection`.
 * @param {object} [options] Options.
 * @param {string[]} [options.exclude] Property names to leave out.
 * @param {string[]} [options.include] Property names to keep. Default: all of them.
 * @returns {SchemaFormOption[]} Options. Empty if the app was built without the schema. They’re
 * shared between the calls, so they mustn’t be changed.
 */
export const getSchemaFormOptions = (definitionName, { exclude = [], include } = {}) => {
  const options = getAllSchemaFormOptions(definitionName, getSchemaDefinitions());

  return exclude.length || include
    ? options.filter(({ key }) => !exclude.includes(key) && (!include || include.includes(key)))
    : options;
};

/**
 * Check if the form of an object would have anything to show.
 * @param {string} definitionName Name of the definition describing the object in the JSON schema.
 * @param {number} nesting How many more levels of forms the form can hold for objects of its own.
 * @returns {boolean} Whether it has an option other than an object, or an object whose own form
 * would have something to show.
 */
export const hasSchemaFormOptions = (definitionName, nesting) => {
  const { nestable } = getCache(getSchemaDefinitions());
  const cacheKey = `${definitionName}:${nesting}`;
  const cached = nestable.get(cacheKey);

  if (cached !== undefined) {
    return cached;
  }

  const result = getSchemaFormOptions(definitionName).some(
    ({ kind, definition }) =>
      kind !== 'object' ||
      (nesting > 0 && hasSchemaFormOptions(/** @type {string} */ (definition), nesting - 1)),
  );

  nestable.set(cacheKey, result);

  return result;
};
