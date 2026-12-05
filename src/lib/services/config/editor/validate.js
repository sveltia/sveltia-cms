import { parseCmsConfig } from '$lib/services/config/parser';
import { getConfigSchemas, validateConfigSchema } from '$lib/services/config/schema';
import { normalizeConfigTemplates } from '$lib/services/config/templates';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * Check a configuration edited with the configuration editor the way the CMS checks one it loads,
 * without applying it: against the JSON schema, then with the parser. The checks that need the
 * repository’s folders, like those of the root directory, are left out, as are the checks of a
 * configuration whose rest is in a private configuration file, which the editor doesn’t handle.
 * @param {Record<string, any>} rawConfig Raw configuration.
 * @returns {{ errors: string[], warnings: string[] }} Messages.
 */
export const validateConfig = (rawConfig) => {
  /** @type {ConfigParserCollectors} */
  const collectors = {
    errors: new Set(),
    warnings: new Set(),
    mediaFields: new Set(),
    relationFields: new Set(),
    formatLocales: new Set(),
  };

  // The parser writes to the configuration, which is copied first, as the CMS does
  const config = /** @type {CmsConfig} */ (
    normalizeConfigTemplates(structuredClone(/** @type {CmsConfig} */ (rawConfig)))
  );

  try {
    validateConfigSchema({ config, schemas: getConfigSchemas(), collectors });
    parseCmsConfig(config, collectors);
  } catch (/** @type {any} */ ex) {
    collectors.errors.add(ex.message);
  }

  return { errors: [...collectors.errors], warnings: [...collectors.warnings] };
};
