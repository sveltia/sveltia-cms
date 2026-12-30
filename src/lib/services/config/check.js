import { flattenCollectionGroups } from '$lib/services/config/collection-groups';
import { expandConfigDateTimeFields } from '$lib/services/config/date-time-fields';
import { removeEmptyValues } from '$lib/services/config/empty-values';
import { flattenConfigFieldGroups } from '$lib/services/config/field-groups';
import { expandConfigFieldsets } from '$lib/services/config/fieldsets';
import { expandConfigImageFields } from '$lib/services/config/image-fields';
import {
  lacksConfigMessages,
  loadConfigMessages,
  replaceUntranslatedMessages,
} from '$lib/services/config/messages';
import { parseCmsConfig } from '$lib/services/config/parser';
import { expandConfigSeoFields } from '$lib/services/config/seo-fields';
import { normalizeConfigTemplates } from '$lib/services/config/templates';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * @typedef {object} SchemaStepArgs
 * @property {CmsConfig} config Copy of the raw configuration, which mustn’t be modified.
 * @property {ConfigParserCollectors} collectors Collectors.
 * @property {boolean} partial Whether the configuration is the public part of one whose rest is in
 * a private configuration file.
 */

/**
 * Prepare a configuration that has been checked against the JSON schema for the app, and parse it,
 * collecting the errors and warnings. See {@link checkConfig} for the steps.
 * @param {CmsConfig} config Copy of the raw configuration, modified in place.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @param {boolean} partial Whether the configuration is the public part of one whose rest is in a
 * private configuration file. See {@link parseCmsConfig}.
 * @throws {Error} If the parser fails on something unexpected.
 */
const prepareConfig = (config, collectors, partial) => {
  // A partial configuration’s collections aren’t checked until the private file has been read
  flattenCollectionGroups(config, partial ? undefined : collectors);
  removeEmptyValues(config);
  // The fieldsets may be in the private configuration file, which hasn’t been read yet
  expandConfigFieldsets(config, partial ? undefined : collectors);
  expandConfigSeoFields(config);
  expandConfigImageFields(config);
  expandConfigDateTimeFields(config);
  flattenConfigFieldGroups(config, collectors);
  normalizeConfigTemplates(config);
  parseCmsConfig(config, collectors, { partial });
};

/**
 * Check a raw configuration, collecting the errors and warnings, and prepare it for the app. A copy
 * is checked against the JSON schema as the user wrote it, the items of its collection groups are
 * moved to the `collections` and `singletons` options, see {@link flattenCollectionGroups}, and
 * it’s then cleared of the empty values the schema has reported, see {@link removeEmptyValues}. Its
 * fieldsets are put where they’re included, see {@link expandConfigFieldsets}, its SEO fields, and
 * its Image and DateTime fields with the `fields` option, are expanded, see
 * {@link expandConfigSeoFields}, {@link expandConfigImageFields} and
 * {@link expandConfigDateTimeFields}, the fields of its field groups are moved to the `fields`
 * option, see {@link flattenConfigFieldGroups}, and its template tags put in their canonical form,
 * e.g. `{{ slug }}` as `{{slug}}`, before it’s parsed. See {@link prepareConfig}.
 * The configuration editor checks a configuration before saving it the same way, so it finds what
 * the CMS would.
 *
 * The schema step is given by the caller, as the schema and its validator are in the
 * `config-schema` chunk: the app only loads it for a configuration that hasn’t passed before, see
 * `validateSchemaIfChanged()`, while the configuration editor, in a chunk of its own, always
 * validates.
 *
 * A build leaves the strings of the errors and warnings out of the main bundle, so a configuration
 * that has any is checked again once they’re loaded. If they can’t be, a message without the
 * details takes the place of the errors. Nothing else is waited for otherwise.
 * @param {CmsConfig} rawConfig Raw configuration, left as it is.
 * @param {ConfigParserCollectors} collectors Collectors, which have to be empty.
 * @param {object} options Options.
 * @param {(args: SchemaStepArgs) => unknown} options.validateSchema Check the configuration against
 * the JSON schema, collecting the violations. It may be asynchronous.
 * @param {boolean} [options.partial] Whether the configuration is the public part of one whose
 * rest is in a private configuration file. See {@link parseCmsConfig}.
 * @returns {Promise<CmsConfig>} Prepared configuration.
 * @throws {Error} If the parser fails on something unexpected.
 */
export const checkConfig = async (rawConfig, collectors, { validateSchema, partial = false }) => {
  const config = structuredClone(rawConfig);

  await validateSchema({ config, collectors, partial });

  /** @type {{ error: unknown } | undefined} */
  let failure;

  try {
    prepareConfig(config, collectors, partial);
  } catch (error) {
    // Thrown below, once the messages collected before the failure have their strings
    failure = { error };
  }

  if (lacksConfigMessages(collectors)) {
    if (await loadConfigMessages()) {
      Object.values(collectors).forEach((set) => set.clear());

      return checkConfig(rawConfig, collectors, { validateSchema, partial });
    }

    replaceUntranslatedMessages(collectors);
  }

  if (failure) {
    throw failure.error;
  }

  return config;
};
