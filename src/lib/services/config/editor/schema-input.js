import { unique } from '@sveltia/utils/array';

import { getDefinitionName } from '$lib/services/config/editor/schema';
import {
  isNumberPairSchema,
  isObjectDefinition,
  isScalarSchema,
  isStringListSchema,
  isStringOrBooleanSchema,
  isTextSchema,
  resolveSchema,
} from '$lib/services/config/editor/schema-shapes';

/**
 * An option of the configuration that the configuration editor offers a simple input for, as its
 * value is a single string, number or boolean, or a short list of them.
 * @typedef {object} SchemaFormOption
 * @property {string} key Property name, e.g. `site_url`.
 * @property {boolean} required Whether the object has to have the option, like the `name` of a
 * field.
 * @property {'string' | 'number' | 'boolean' | 'select' | 'strings' | 'pair' | 'object' |
 * 'choice' | 'properties' | 'items' | 'value' | 'values' | 'wrapped'} kind
 * Kind of input: a text input, a number input, a list to choose from, which offers `true` and
 * `false` for a boolean, see {@link getSelectValues}, a multi-line text input for a list of
 * strings, one per line, two number inputs for a pair of numbers, like the `center` of a Map
 * field, a form of its own for an object, or a list to choose from that also offers an object,
 * which then gets a form of its own, like the `i18n` option of a collection, which is `true`,
 * `false` or an object, a list of properties, each a name or an object, like the `fields` option
 * of an Image or SEO field, or a list of objects, each of which gets a form of its own, like the
 * `preview_sizes` option of the editor. The items of such a list can be strings as well, like the
 * `table_columns` option of a collection. A value is a string, a number or a boolean whose type the
 * user chooses, like the `eq` option of a view filter, and values are a list of them, like the
 * `values` option of a Relation field filter. A wrapped list is a list of items, or an object
 * holding that list along with a `default`, like the `view_filters` option of a collection.
 * @property {string[]} [values] Values to choose from. `select`, `choice` and `properties` only. A
 * boolean is offered as `true` and `false`.
 * @property {boolean} [integer] Whether the number has to be an integer. `number` and `choice`
 * with `number` only.
 * @property {string} [definition] Name of the definition describing the object in the JSON schema.
 * `object`, `choice`, `properties`, `items` and `wrapped` only, and optional for `choice`. For
 * `wrapped`, it describes the object holding the list.
 * @property {boolean} [text] Whether any text can be entered as well, like the template the `slug`
 * option of a collection takes along with an object, or the items of a list can be strings.
 * `choice` and `items` only.
 * @property {string} [nameKey] Property of an item that names it, its first required string one,
 * which a string item stands for. `items` only.
 * @property {string[]} [stringKeys] Properties of an item a string item stands for, all set to it,
 * when an object requires more than one, like the `label` and `value` of an option of a rich text
 * image’s `class`. `items` with `text` only.
 * @property {boolean} [list] Whether a list of strings can be entered as well, one per line, like
 * the field names the `thumbnail` option of a collection takes along with a single one. `choice`
 * only.
 * @property {boolean} [number] Whether a number can be entered as well, like the `step` option of a
 * DateTime field, which is a number or `any`. `choice` only.
 * @property {boolean} [pair] Whether a pair of numbers can be entered as well, like the `length`
 * option of an SEO property, which is `false` or a pair. `choice` only.
 * @property {boolean} [single] Whether a single value can be given instead of a list, like the
 * `value` option of a collection filter. `values` only.
 * @property {string} [listKey] Property of the object holding the list, e.g. `filters`. `wrapped`
 * only.
 * @property {SchemaFormInput} [item] Input of the list given on its own. `wrapped` only.
 * @property {boolean} [stringList] Whether the object’s list is a list of strings, like the
 * `fields` of the sortable fields, rather than of the items. `wrapped` only.
 */

/**
 * @typedef {Pick<
 * SchemaFormOption,
 * 'kind' | 'values' | 'integer' | 'definition' | 'text' | 'list' | 'number' | 'pair' | 'nameKey' |
 * 'stringKeys' | 'single' | 'listKey' | 'item' | 'stringList'
 * >} SchemaFormInput
 */

/**
 * Inputs of options the schema gives no type, which are known to take strings, numbers or booleans.
 * Others, like the `default` option of a List field, are only edited in the file.
 * @type {Record<string, Record<string, SchemaFormInput>>}
 */
const UNTYPED_INPUTS = {
  CollectionFilter: { value: { kind: 'values', single: true } },
  RelationFieldFilterOptions: { values: { kind: 'values' } },
};

/**
 * Get the values to choose from, other than an object, for an option that can be one of several
 * kinds of values.
 * @param {Record<string, any>[]} schemas Schemas of the values.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {{ values: string[], text: boolean, list: boolean, number: boolean, pair: boolean,
 * integer: boolean } | undefined} Values, booleans as `true` and `false`, and whether any text, a
 * list of strings, a number or a pair of numbers can be entered, or `undefined` if any of the
 * schemas isn’t one of those.
 */
const getChoiceValues = (schemas, definitions) => {
  /** @type {string[][]} */
  const lists = [];
  let text = false;
  let list = false;
  let number = false;
  let pair = false;
  let integer = false;

  const valid = schemas.every((schema) => {
    const resolved = resolveSchema(schema, definitions);

    if (isTextSchema(resolved)) {
      text = true;

      return true;
    }

    if (isStringListSchema(resolved, definitions)) {
      list = true;

      return true;
    }

    if (isNumberPairSchema(resolved, definitions)) {
      pair = true;

      return true;
    }

    if (resolved?.type === 'boolean') {
      lists.push('const' in resolved ? [String(resolved.const)] : ['true', 'false']);

      return true;
    }

    if (
      (resolved?.type === 'number' || resolved?.type === 'integer') &&
      !('const' in resolved) &&
      !('enum' in resolved)
    ) {
      number = true;
      integer = resolved.type === 'integer';

      return true;
    }

    // eslint-disable-next-line no-use-before-define
    const input = getSchemaInput(schema, definitions);

    if (input?.kind === 'select') {
      lists.push(/** @type {string[]} */ (input.values));

      return true;
    }

    // A choice within a choice, like a field’s `i18n` strategy along with another value
    if (input?.kind === 'choice' && !input.definition) {
      lists.push(/** @type {string[]} */ (input.values));
      text ||= !!input.text;
      list ||= !!input.list;
      number ||= !!input.number;
      pair ||= !!input.pair;
      integer ||= !!input.integer;

      return true;
    }

    return false;
  });

  return valid ? { values: unique(lists.flat()), text, list, number, pair, integer } : undefined;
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
 * Definitions of the items of lists that have an editor of their own, or are only edited in the
 * file, like the AI providers, which can hold API keys.
 */
const SEPARATE_ITEM_DEFINITIONS = [
  'AiProviderConfig',
  'CollectionFile',
  'CompanionFile',
  'FieldGroup',
  'VariableFieldType',
];

/**
 * Get the input to offer for a list whose items are objects of one definition, each with a form of
 * its own, or strings or such objects. A list whose objects require a property without an input
 * isn’t offered, as an item added to it couldn’t be completed.
 * @param {Record<string, any>} schema Schema, already resolved.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @param {string[]} seen Definitions of the lists this one is in as a required property, which
 * stops a definition that requires a list of itself.
 * @returns {SchemaFormInput | undefined} Input, or `undefined` if the schema isn’t such a list.
 */
const getItemsInput = ({ type, items }, definitions, seen) => {
  if (type !== 'array' || !items || Array.isArray(items)) {
    return undefined;
  }

  /** @type {Record<string, any>[]} */
  const branches = Array.isArray(items.anyOf) ? items.anyOf : [items];
  /** @type {{ $ref: string }[]} */
  const objects = branches.filter((branch) => isObjectDefinition(branch, definitions));
  const others = branches.filter((branch) => !objects.includes(/** @type {any} */ (branch)));
  const allStrings = others.every((branch) => isTextSchema(resolveSchema(branch, definitions)));

  if (objects.length !== 1 || !allStrings) {
    return undefined;
  }

  const definition = getDefinitionName(objects[0].$ref);

  if (SEPARATE_ITEM_DEFINITIONS.includes(definition) || seen.includes(definition)) {
    return undefined;
  }

  const { properties } = definitions[definition];
  /** @type {string[]} */
  const required = definitions[definition].required ?? [];

  const inputs = required.map((key) =>
    // eslint-disable-next-line no-use-before-define
    getOptionInput(definition, key, properties[key], definitions, [...seen, definition]),
  );

  if (inputs.includes(undefined)) {
    return undefined;
  }

  const nameKey = required.find((_key, index) => inputs[index]?.kind === 'string');

  // A string item stands for the properties an object of it requires, which have to be strings
  if (others.length && (!nameKey || inputs.some((input) => input?.kind !== 'string'))) {
    return undefined;
  }

  return {
    kind: 'items',
    definition,
    ...(nameKey ? { nameKey } : {}),
    ...(others.length ? { text: true } : {}),
    ...(others.length && required.length > 1 ? { stringKeys: required } : {}),
  };
};

/**
 * Get the input of a choice between a list of items and an object holding that list, along with
 * other options, like the `view_filters` option of a collection.
 * @param {Record<string, any>[]} branches Schemas of the values.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @param {string[]} seen See {@link getItemsInput}.
 * @returns {SchemaFormInput | undefined} Input, or `undefined` if it’s not such a choice.
 */
const getWrappedInput = (branches, definitions, seen) => {
  const object = branches.find((branch) => isObjectDefinition(branch, definitions));
  const list = branches.find((branch) => branch !== object);

  if (branches.length !== 2 || !object || !list) {
    return undefined;
  }

  const item = getItemsInput(
    /** @type {Record<string, any>} */ (resolveSchema(list, definitions)),
    definitions,
    seen,
  );

  const definition = getDefinitionName(object.$ref);
  const { properties, required } = definitions[definition];

  if (!item || required?.length !== 1) {
    return undefined;
  }

  const [listKey] = required;
  // eslint-disable-next-line no-use-before-define
  const input = getSchemaInput(properties[listKey], definitions);
  const stringList = input?.kind === 'strings' && !!item.text;

  return stringList || (input?.kind === 'items' && input.definition === item.definition)
    ? { kind: 'wrapped', definition, listKey, item, ...(stringList ? { stringList } : {}) }
    : undefined;
};

/**
 * Get the input of a choice between a set of values and, optionally, an object. A choice of strings
 * only is left to the caller, as it’s a plain list to choose from, and so are numbers or text that
 * can’t be told apart from each other in a single list.
 * @param {Record<string, any>[]} branches Schemas of the values.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {SchemaFormInput | undefined} Input, or `undefined` if it’s not such a choice.
 */
const getChoiceInput = (branches, definitions) => {
  /** @type {{ $ref: string }[]} */
  const objects = branches.filter((item) => isObjectDefinition(item, definitions));

  const choice = getChoiceValues(
    branches.filter((item) => !objects.includes(/** @type {any} */ (item))),
    definitions,
  );

  if (!choice || objects.length > 1) {
    return undefined;
  }

  const { values, text, list, number, pair, integer } = choice;
  // A boolean along with strings can’t be a plain list, which would save `true` as a string
  const hasBoolean = values.some((value) => value === 'true' || value === 'false');

  // Only a number next to constant strings can be told apart from them
  if (number && (text || list || !values.length)) {
    return undefined;
  }

  if (!objects.length && !text && !list && !number && !pair && !hasBoolean) {
    return undefined;
  }

  // Text of more than one form, like a pattern that is also a regular expression
  if (!objects.length && !values.length && !list && !pair) {
    return { kind: 'string' };
  }

  return {
    kind: 'choice',
    values,
    ...(text ? { text: true } : {}),
    ...(list ? { list: true } : {}),
    ...(number ? { number: true, integer } : {}),
    ...(pair ? { pair: true } : {}),
    ...(objects.length ? { definition: getDefinitionName(objects[0].$ref) } : {}),
  };
};

/**
 * Get the input to offer for a value described by the given schema.
 * @param {Record<string, any>} schema Schema of the value.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @param {string[]} [seen] See {@link getItemsInput}.
 * @returns {SchemaFormInput | undefined} Input, or `undefined` if the value isn’t a single string,
 * number or boolean, or may be more than one of them, which the editor doesn’t handle yet.
 */
export const getSchemaInput = (schema, definitions, seen = []) => {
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

  const itemsInput = getItemsInput(resolved, definitions, seen);

  if (itemsInput) {
    return itemsInput;
  }

  if (resolved.type === 'array' && isScalarSchema(resolveSchema(resolved.items, definitions))) {
    return { kind: 'values' };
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

  if (isNumberPairSchema(resolved, definitions)) {
    return { kind: 'pair' };
  }

  if (isScalarSchema(resolved)) {
    return { kind: 'value' };
  }

  if (isStringOrBooleanSchema(resolved)) {
    return { kind: 'choice', values: ['true', 'false'], text: true };
  }

  // A choice of values, any text or an object, like `true`, `false` or the options of a
  // collection’s i18n, or a template or the options of a collection’s slug
  if (Array.isArray(resolved.anyOf) && resolved.anyOf.length > 1) {
    const wrappedInput = getWrappedInput(resolved.anyOf, definitions, seen);

    if (wrappedInput) {
      return wrappedInput;
    }

    const choiceInput = getChoiceInput(resolved.anyOf, definitions);

    if (choiceInput) {
      return choiceInput;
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
 * Get the input to offer for an option of a definition, see {@link getSchemaInput}.
 * @param {string} definitionName Name of the definition in the JSON schema.
 * @param {string} key Option name.
 * @param {Record<string, any>} schema Schema of the option.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @param {string[]} [seen] See {@link getItemsInput}.
 * @returns {SchemaFormInput | undefined} Input, or `undefined` if the option isn’t offered.
 */
export const getOptionInput = (definitionName, key, schema, definitions, seen = []) =>
  UNTYPED_INPUTS[definitionName]?.[key] ?? getSchemaInput(schema, definitions, seen);
