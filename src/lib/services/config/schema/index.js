import {
  applyCustomFieldSchemas,
  getCustomFieldSchemaSignature,
} from '$lib/services/config/schema/custom-fields';
import { reportSchemaErrors } from '$lib/services/config/schema/errors';
import { compileSchema } from '$lib/services/config/schema/validator';
import { mapValuesDeep } from '$lib/services/utils/object';

/**
 * @import {
 * ConfigParserCollectors,
 * ConfigSchemas,
 * SchemaValidationError,
 * } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

export { getConfigSchemas } from '$lib/services/config/schema/loader';

/**
 * Replace every regular expression object in a configuration with its source string, so it can be
 * validated as the pattern it stands for. A configuration file can only hold a pattern as a
 * string, which is what the schema describes, while the JS API also accepts a `RegExp` object
 * wherever a pattern is expected.
 * @param {any} value Configuration, or any value within it.
 * @returns {any} Value with every `RegExp` replaced.
 */
const replaceRegExps = (value) =>
  mapValuesDeep(value, (item) => (item instanceof RegExp ? item.source : undefined));

/**
 * Options of which the schema requires one, but which a private configuration file can hold.
 */
const CONTENT_OPTIONS = ['collections', 'singletons'];

/**
 * Check whether a schema violation is the lack of both `collections` and `singletons`, which the
 * public part of a configuration may well have, as a private configuration file holds them.
 * @param {SchemaValidationError} error Violation.
 * @returns {boolean} Result.
 */
const isMissingContent = ({ instancePath, keyword, params }) =>
  instancePath === '' &&
  (keyword === 'anyOf' ||
    keyword === 'if' ||
    (keyword === 'required' && CONTENT_OPTIONS.includes(params.missingProperty)));

/**
 * @typedef {(config: any) => SchemaValidationError[]} CompiledValidator
 */

/**
 * Validators compiled for each schema variant, the strict or the lenient one, along with the field
 * types registered with a schema they were extended with, see
 * {@link getCustomFieldSchemaSignature}.
 * @type {WeakMap<Record<string, any>, { signature: any[], validate: CompiledValidator }>}
 */
const validators = new WeakMap();

/**
 * Get the function that validates a configuration against a schema, compiled once for the schema
 * and the field types registered with a schema, as the configuration may be validated many times,
 * e.g. by the configuration editor. A field type registered later compiles it again.
 * @param {Record<string, any>} schema Schema.
 * @returns {CompiledValidator} Function.
 */
const getValidator = (schema) => {
  const signature = getCustomFieldSchemaSignature();
  const cached = validators.get(schema);

  if (
    cached?.signature.length === signature.length &&
    cached.signature.every((item, index) => item === signature[index])
  ) {
    return cached.validate;
  }

  const validate = compileSchema(applyCustomFieldSchemas(schema));

  validators.set(schema, { signature, validate });

  return validate;
};

/**
 * Validate a CMS configuration against the JSON schema and collect any violation as a
 * configuration error.
 *
 * Nothing here can keep a user out of the CMS by accident: an unexpected failure skips validation
 * instead of failing the configuration.
 * @param {object} args Arguments.
 * @param {CmsConfig} args.config Raw CMS configuration.
 * @param {ConfigSchemas | undefined} args.schemas Schemas to validate against, if the app was
 * built with one.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 * @param {boolean} [args.partial] Whether the configuration is the public part of one whose rest is
 * in a private configuration file. The collections and singletons aren’t required then.
 */
export const validateConfigSchema = ({ config, schemas, collectors, partial = false }) => {
  if (!schemas) {
    return;
  }

  try {
    const target = replaceRegExps(config);

    /**
     * Validate the configuration against a schema.
     * @param {Record<string, any>} schema Schema.
     * @returns {SchemaValidationError[]} Violations.
     */
    const validate = (schema) => {
      const found = getValidator(schema)(target);

      return partial ? found.filter((error) => !isMissingContent(error)) : found;
    };

    const errors = validate(schemas.strict);

    if (!errors.length) {
      return;
    }

    const unknown = errors.filter(({ keyword }) => keyword === 'additionalProperties');
    // A property the schema doesn’t describe is only worth a warning, but it fails the object
    // holding it, and with it the branch of a union that object was meant to match — an
    // `index_file` written as an object would be reported as having to be a boolean, the only
    // branch left. So once an unknown property is found, everything else is collected again from
    // the schema that accepts one, where only the genuine violations remain.
    const violations = unknown.length ? validate(schemas.lenient) : errors;

    reportSchemaErrors({ config, errors: [...unknown, ...violations], collectors });
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.warn('Skipping configuration schema validation', ex);
  }
};
