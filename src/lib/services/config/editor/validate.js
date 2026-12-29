import { _ } from '@sveltia/i18n';

import { checkConfig } from '$lib/services/config/check';
import { getConfigSchemas, validateConfigSchema } from '$lib/services/config/schema';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * Check a configuration edited with the configuration editor the way the CMS checks one it loads,
 * without applying it: against the JSON schema, then with the parser. The checks that need the
 * repository’s folders, like those of the root directory, are left out, as are the checks of a
 * configuration whose rest is in a private configuration file, which the editor doesn’t handle.
 * The schema is always checked here, whether or not the configuration has passed before, so an
 * invalid one can never be saved because the check was skipped. A configuration the schema couldn’t
 * be checked against counts as invalid.
 * @param {Record<string, any>} rawConfig Raw configuration.
 * @returns {Promise<{ errors: string[], warnings: string[] }>} Messages.
 */
export const validateConfig = async (rawConfig) => {
  /** @type {ConfigParserCollectors} */
  const collectors = {
    errors: new Set(),
    warnings: new Set(),
    mediaFields: new Set(),
    relationFields: new Set(),
    richTextFields: new Set(),
    formatLocales: new Set(),
  };

  try {
    await checkConfig(/** @type {CmsConfig} */ (rawConfig), collectors, {
      /**
       * Check the configuration against the JSON schema.
       * @param {import('$lib/services/config/check').SchemaStepArgs} args Arguments.
       */
      validateSchema: (args) => {
        const schemas = getConfigSchemas();

        // A dev server that has never run a production build has no schema to check against
        if (validateConfigSchema({ ...args, schemas }) === 'failed' && schemas) {
          collectors.errors.add(_('config.error.unexpected'));
        }
      },
    });
  } catch (/** @type {any} */ ex) {
    collectors.errors.add(ex.message);
  }

  return { errors: [...collectors.errors], warnings: [...collectors.warnings] };
};
