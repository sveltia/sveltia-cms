import { expandConfigDateTimeFields } from '$lib/services/config/date-time-fields';
import { removeEmptyValues } from '$lib/services/config/empty-values';
import { flattenConfigFieldGroups } from '$lib/services/config/field-groups';
import { expandConfigFieldsets } from '$lib/services/config/fieldsets';
import { expandConfigImageFields } from '$lib/services/config/image-fields';
import { parseCmsConfig } from '$lib/services/config/parser';
import { getConfigSchemas, validateConfigSchema } from '$lib/services/config/schema';
import { expandConfigSeoFields } from '$lib/services/config/seo-fields';
import { normalizeConfigTemplates } from '$lib/services/config/templates';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * Check a raw configuration, collecting the errors and warnings, and prepare it for the app. A copy
 * is checked against the JSON schema as the user wrote it, then cleared of the empty values the
 * schema has reported, see {@link removeEmptyValues}. Its fieldsets are put where they’re included,
 * see {@link expandConfigFieldsets}, its SEO fields, and its Image and DateTime fields with the
 * `fields` option, are expanded, see {@link expandConfigSeoFields},
 * {@link expandConfigImageFields} and {@link expandConfigDateTimeFields}, the fields of its field
 * groups are moved to the `fields` option, see {@link flattenConfigFieldGroups}, and its template
 * tags put in their canonical form, e.g. `{{ slug }}` as `{{slug}}`, before it’s parsed.
 * The configuration editor checks a configuration before saving it the same way, so it finds what
 * the CMS would.
 * @param {CmsConfig} rawConfig Raw configuration, left as it is.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @param {object} [options] Options.
 * @param {boolean} [options.partial] Whether the configuration is the public part of one whose
 * rest is in a private configuration file. See {@link parseCmsConfig}.
 * @returns {CmsConfig} Prepared configuration.
 * @throws {Error} If the parser fails on something unexpected.
 */
export const checkConfig = (rawConfig, collectors, { partial = false } = {}) => {
  const config = structuredClone(rawConfig);

  validateConfigSchema({ config, schemas: getConfigSchemas(), collectors, partial });
  removeEmptyValues(config);
  // The fieldsets may be in the private configuration file, which hasn’t been read yet
  expandConfigFieldsets(config, partial ? undefined : collectors);
  expandConfigSeoFields(config);
  expandConfigImageFields(config);
  expandConfigDateTimeFields(config);
  flattenConfigFieldGroups(config, collectors);
  normalizeConfigTemplates(config);
  parseCmsConfig(config, collectors, { partial });

  return config;
};
