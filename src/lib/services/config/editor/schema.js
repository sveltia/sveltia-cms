import { getRawConfigSchema } from '$lib/services/config/schema/loader';

/**
 * Get the definitions of the JSON schema bundled with the app, which the configuration editor
 * builds its forms from.
 * @returns {Record<string, any>} Definitions, keyed by name. Empty if the app was built without the
 * schema.
 */
export const getSchemaDefinitions = () => getRawConfigSchema()?.definitions ?? {};

/**
 * Get the name of the definition a reference in the JSON schema points to.
 * @param {string} ref Reference, e.g. `#/definitions/StringField`.
 * @returns {string} Definition name, e.g. `StringField`.
 */
export const getDefinitionName = (ref) => ref.replace('#/definitions/', '');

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
