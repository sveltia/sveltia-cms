import { isObject } from '@sveltia/utils/object';

import { getDefinitionName } from '$lib/services/config/editor/schema';

/**
 * Resolve a reference to a definition in the JSON schema.
 * @param {Record<string, any>} schema Schema, which may be a reference.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {Record<string, any> | undefined} Schema the reference points to, or the schema itself.
 */
export const resolveSchema = (schema, definitions) =>
  typeof schema?.$ref === 'string' ? definitions[getDefinitionName(schema.$ref)] : schema;

/**
 * Check if a schema describes any text, rather than fixed strings to choose from.
 * @param {Record<string, any> | undefined} schema Schema, already resolved.
 * @returns {boolean} Result.
 */
export const isTextSchema = (schema) =>
  schema?.type === 'string' && !('const' in schema) && !('enum' in schema);

/**
 * Check if a schema describes a list whose items can be strings.
 * @param {Record<string, any> | undefined} schema Schema, already resolved.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {boolean} Result. A tuple, whose `items` is an array, is not such a list.
 */
export const isStringListSchema = (schema, definitions) => {
  if (schema?.type !== 'array' || !schema.items || Array.isArray(schema.items)) {
    return false;
  }

  const itemType = resolveSchema(schema.items, definitions)?.type;

  return itemType === 'string' || (Array.isArray(itemType) && itemType.includes('string'));
};

/**
 * Check if a schema describes a list of exactly two numbers, like the `center` of a Map field.
 * @param {Record<string, any> | undefined} schema Schema, already resolved.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {boolean} Result.
 */
export const isNumberPairSchema = (schema, definitions) =>
  schema?.type === 'array' &&
  schema.minItems === 2 &&
  schema.maxItems === 2 &&
  !Array.isArray(schema.items) &&
  resolveSchema(schema.items, definitions)?.type === 'number';

/**
 * Check if a schema describes a string or a boolean, like the `date_format` of a DateTime field.
 * @param {Record<string, any>} schema Schema, already resolved.
 * @returns {boolean} Result.
 */
export const isStringOrBooleanSchema = ({ type }) =>
  Array.isArray(type) && type.length === 2 && type.includes('string') && type.includes('boolean');

/**
 * Check if a schema describes a string, a number or a boolean, like the `eq` option of a view
 * filter, whose type matters.
 * @param {Record<string, any> | undefined} schema Schema, already resolved.
 * @returns {boolean} Result.
 */
export const isScalarSchema = (schema) => {
  const type = schema?.type;

  return (
    Array.isArray(type) &&
    type.length === 3 &&
    ['string', 'number', 'boolean'].every((name) => type.includes(name))
  );
};

/**
 * Check if a schema refers to a definition describing an object, which can get a form of its own.
 * @param {Record<string, any>} schema Schema.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {schema is { $ref: string }} Result.
 */
export const isObjectDefinition = (schema, definitions) => {
  const resolved = resolveSchema(schema, definitions);

  return (
    typeof schema?.$ref === 'string' && resolved?.type === 'object' && isObject(resolved.properties)
  );
};
