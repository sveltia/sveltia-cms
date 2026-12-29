import { getHash } from '@sveltia/utils/crypto';
import { LocalStorage } from '@sveltia/utils/storage';

import { version } from '$lib/services/app';
import { createChunkModule } from '$lib/services/app/chunks';
import { getCustomFieldSchemaSignature } from '$lib/services/config/custom-field-signature';
import { serialize } from '$lib/services/config/serialize';

/**
 * @import { SchemaStepArgs } from '$lib/services/config/check';
 */

/**
 * Key of the hashes of the configurations that have passed schema validation, kept in the local
 * storage.
 */
export const VALIDATED_CONFIG_STORAGE_KEY = 'sveltia-cms.validated-configs';

/**
 * Number of hashes kept. A site with a private configuration file validates twice per session: the
 * public part, then the whole.
 */
const MAX_HASHES = 5;
/**
 * How long to wait for the chunk, in milliseconds. A request can be left hanging rather than fail,
 * e.g. by a firewall, and the CMS doesn’t start until the configuration has been checked.
 */
const LOAD_TIMEOUT = 5000;
/**
 * Loader of the chunk holding the configuration schema and its validator.
 */
const schemaChunk = createChunkModule('config-schema');

/**
 * Get the text telling apart what a configuration is validated with: the CMS version, which the
 * schema is bundled with, whether the configuration is partial, the configuration itself, and the
 * schemas of the custom field types.
 * @param {SchemaStepArgs} args Arguments.
 * @returns {string | undefined} Text, or `undefined` if it can’t be made, or in development, where
 * the schema changes without the version, so the configuration is always validated.
 */
const getValidationKey = ({ config, partial }) => {
  if (import.meta.env.DEV) {
    return undefined;
  }

  try {
    return serialize([version, partial, config, getCustomFieldSchemaSignature()]);
  } catch {
    return undefined;
  }
};

/**
 * Get the hashes of the configurations that have passed.
 * @returns {Promise<string[]>} Hashes, the latest first. Empty if the storage can’t be read.
 */
const getValidatedHashes = async () => {
  try {
    const hashes = await LocalStorage.get(VALIDATED_CONFIG_STORAGE_KEY);

    return Array.isArray(hashes) ? hashes : [];
  } catch {
    return [];
  }
};

/**
 * Check whether a configuration with the given key has passed before.
 * @param {string} key Key, see {@link getValidationKey}.
 * @returns {Promise<boolean>} Result. `false` if it can’t be told.
 */
const hasPassed = async (key) => {
  try {
    return (await getValidatedHashes()).includes(await getHash(key));
  } catch {
    return false;
  }
};

/**
 * Remember that a configuration with the given key has passed.
 * @param {string} key Key, see {@link getValidationKey}.
 * @returns {Promise<void>} Nothing. A failure to remember is ignored.
 */
const rememberPassed = async (key) => {
  try {
    const hash = await getHash(key);
    const hashes = (await getValidatedHashes()).filter((item) => item !== hash);

    await LocalStorage.set(VALIDATED_CONFIG_STORAGE_KEY, [hash, ...hashes].slice(0, MAX_HASHES));
  } catch {
    // Storage is not available
  }
};

/**
 * Load the chunk, giving up after {@link LOAD_TIMEOUT}.
 * @returns {Promise<typeof import('$lib/chunks/config-schema')>} Chunk.
 * @throws {Error} If the chunk can’t be loaded in time.
 */
const loadSchemaChunk = async () => {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  try {
    return await Promise.race([
      schemaChunk.load(),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('The configuration schema is taking too long to load.'));
        }, LOAD_TIMEOUT);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Check a configuration against the JSON schema, collecting the violations, unless it has passed as
 * it is before. The schema and its validator are loaded only then. A configuration is remembered
 * only once it has been validated without any message, so a warning is shown on every load. If the
 * chunk can’t be loaded in time, validation is skipped: it has never been allowed to keep a user
 * out of the CMS.
 * @param {SchemaStepArgs} args Arguments.
 */
export const validateSchemaIfChanged = async (args) => {
  const key = getValidationKey(args);

  if (key !== undefined && (await hasPassed(key))) {
    return;
  }

  /** @type {typeof import('$lib/chunks/config-schema')} */
  let chunk;

  try {
    chunk = await loadSchemaChunk();
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.warn('Skipping configuration schema validation', ex);

    return;
  }

  // Read again, as custom field types may have been registered while the chunk was loading
  const validatedKey = getValidationKey(args);
  const status = chunk.validateConfigSchema({ ...args, schemas: chunk.getConfigSchemas() });
  const { errors, warnings } = args.collectors;

  if (validatedKey !== undefined && status === 'checked' && !errors.size && !warnings.size) {
    await rememberPassed(validatedKey);
  }
};
