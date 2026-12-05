import { isObject } from '@sveltia/utils/object';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';

/**
 * Options of the backend that aren’t edited here: its name, which picks another kind of backend
 * and with it another set of options, and the private configuration file, which would keep the
 * editor from saving the file at all.
 */
export const BACKEND_EXCLUDED_OPTIONS = ['name', 'private_config'];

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
      ? getMemberDefinitions(member.$ref.replace('#/definitions/', ''), definitions, depth - 1)
      : [],
  );
};

/**
 * Get the name of the JSON schema definition describing the backend of a configuration, which the
 * editor builds its form from.
 * @param {Record<string, any>} config Configuration.
 * @returns {string | undefined} Definition name, e.g. `GitHubBackend`, or `undefined` if the
 * configuration has no backend, or one the schema doesn’t describe, or the app was built without
 * the schema.
 */
export const getBackendDefinition = (config) => {
  const name = isObject(config.backend) ? config.backend.name : undefined;
  const definitions = getRawConfigSchema()?.definitions ?? {};

  if (typeof name !== 'string') {
    return undefined;
  }

  return getMemberDefinitions('Backend', definitions).find(
    (definition) => definitions[definition]?.properties?.name?.const === name,
  );
};
