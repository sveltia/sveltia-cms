import { isObject } from '@sveltia/utils/object';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';

/**
 * Get the name of the definition a reference in the JSON schema points to.
 * @param {string} ref Reference, e.g. `#/definitions/StringField`.
 * @returns {string} Definition name, e.g. `StringField`.
 */
export const getDefinitionName = (ref) => ref.replace('#/definitions/', '');

/**
 * Definitions with the objects described inline given a definition of their own, keyed by the
 * definitions of the JSON schema they were made from, which don’t change once loaded.
 * @type {WeakMap<Record<string, any>, Record<string, any>>}
 */
const hoistedDefinitions = new WeakMap();

/**
 * Give each object described inline, like the `imagekit` option of the media libraries, a
 * definition of its own, and refer to it, so the editor handles it like any other object. The
 * schema given is left as it is, as configurations are validated against it.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {Record<string, any>} Definitions.
 */
const hoistInlineObjects = (definitions) => {
  /** @type {Record<string, any>} */
  const result = { ...definitions };

  /**
   * Replace the objects described inline in a schema with references.
   * @param {any} schema Schema.
   * @param {string} name Name to give a definition made from it.
   * @returns {any} Schema.
   */
  const hoist = (schema, name) => {
    if (Array.isArray(schema)) {
      return schema.map((item) => hoist(item, name));
    }

    if (!isObject(schema)) {
      return schema;
    }

    const { anyOf, items, properties, type } = schema;

    if (type === 'object' && isObject(properties)) {
      let definitionName = name;

      // A name made up here mustn’t take the place of another, e.g. of another branch of a choice
      for (let index = 2; definitionName in result; index += 1) {
        definitionName = `${name}~${index}`;
      }

      // Claim the name before going deeper
      result[definitionName] = schema;
      result[definitionName] = {
        ...schema,
        // eslint-disable-next-line no-use-before-define
        properties: hoistProperties(properties, definitionName),
      };

      return { $ref: `#/definitions/${definitionName}` };
    }

    return {
      ...schema,
      ...(anyOf ? { anyOf: hoist(anyOf, name) } : {}),
      ...(items ? { items: hoist(items, name) } : {}),
    };
  };

  /**
   * Replace the objects described inline in the properties of an object with references.
   * @param {Record<string, any>} properties Properties.
   * @param {string} parentName Name of the definition of the object.
   * @returns {Record<string, any>} Properties.
   */
  const hoistProperties = (properties, parentName) =>
    Object.fromEntries(
      Object.entries(properties).map(([key, schema]) => [
        key,
        // Real definition names, which come from type names, have no `~`
        hoist(schema, `${parentName}~${key}`),
      ]),
    );

  // Only the properties of a definition are walked: the objects a definition itself lists in
  // `anyOf` are its variants, e.g. those of the legacy `media_library` option
  Object.entries(definitions).forEach(([name, definition]) => {
    if (isObject(definition?.properties)) {
      result[name] = { ...definition, properties: hoistProperties(definition.properties, name) };
    }
  });

  return result;
};

/**
 * Get the definitions of the JSON schema bundled with the app, which the configuration editor
 * builds its forms from. The objects described inline have definitions of their own, see
 * {@link hoistInlineObjects}.
 * @returns {Record<string, any>} Definitions, keyed by name. Empty if the app was built without the
 * schema.
 */
export const getSchemaDefinitions = () => {
  const definitions = getRawConfigSchema()?.definitions;

  if (!definitions) {
    return {};
  }

  let hoisted = hoistedDefinitions.get(definitions);

  if (!hoisted) {
    hoisted = hoistInlineObjects(definitions);
    hoistedDefinitions.set(definitions, hoisted);
  }

  return hoisted;
};

/**
 * Get the names of the definitions a definition in the JSON schema stands for: itself, or those it
 * lists in `anyOf`, followed through, like `Backend`, which lists the Git backends and the test
 * backend.
 * @param {string} name Definition name.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @param {number} [depth] How deep the lists can be followed, which stops a list that refers to
 * itself.
 * @returns {string[]} Definition names.
 */
const getMemberDefinitions = (name, definitions, depth = 3) => {
  /** @type {Record<string, any>[] | undefined} */
  const members = definitions[name]?.anyOf;

  if (!Array.isArray(members)) {
    return [name];
  }

  if (!depth) {
    return [];
  }

  return members.flatMap((member) =>
    typeof member?.$ref === 'string'
      ? getMemberDefinitions(getDefinitionName(member.$ref), definitions, depth - 1)
      : [],
  );
};

/**
 * Find the definition among those a definition in the JSON schema stands for, see
 * {@link getMemberDefinitions}, whose property has a given constant value, like the backend
 * definition whose `name` is `github`, or the field definition whose `widget` is `string`.
 * @param {string[]} groupNames Names of the definitions to look in, in order.
 * @param {string} key Property name.
 * @param {any} value Constant value of the property.
 * @returns {string | undefined} Definition name, or `undefined` if no definition matches, or the
 * app was built without the schema.
 */
export const findMemberDefinition = (groupNames, key, value) => {
  const definitions = getSchemaDefinitions();

  return groupNames
    .flatMap((groupName) => getMemberDefinitions(groupName, definitions))
    .find((name) => definitions[name]?.properties?.[key]?.const === value);
};

/**
 * Get an empty value for a required option, which the user then fills in. Validation reports an
 * empty string, so a missing value isn’t saved unnoticed.
 * @param {Record<string, any> | undefined} schema Schema of the option.
 * @returns {any} Value.
 */
const getEmptyValue = (schema) => {
  const type = schema?.type ?? schema?.anyOf?.[0]?.type;

  if (type === 'array') {
    return [];
  }

  if (type === 'object') {
    return {};
  }

  if (type === 'boolean') {
    return false;
  }

  if (type === 'number' || type === 'integer') {
    return 0;
  }

  return '';
};

/**
 * Add the options a definition requires that an object, e.g. a field, lacks.
 * @param {Record<string, any>} object Object.
 * @param {string} definitionName Name of the definition in the JSON schema.
 */
export const addRequiredOptions = (object, definitionName) => {
  const definition = getSchemaDefinitions()[definitionName];
  /** @type {string[]} */
  const required = definition?.required ?? [];

  required.forEach((key) => {
    if (!(key in object)) {
      object[key] = getEmptyValue(definition?.properties?.[key]);
    }
  });
};
