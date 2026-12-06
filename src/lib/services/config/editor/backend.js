import { isObject } from '@sveltia/utils/object';

import { findMemberDefinition } from '$lib/services/config/editor/schema';

/**
 * Options of the backend that aren’t edited here: its name, which picks another kind of backend
 * and with it another set of options, and the private configuration file, which would keep the
 * editor from saving the file at all.
 */
export const BACKEND_EXCLUDED_OPTIONS = ['name', 'private_config'];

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

  if (typeof name !== 'string') {
    return undefined;
  }

  return findMemberDefinition(['Backend'], 'name', name);
};
