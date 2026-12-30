/**
 * Entry point of the `config-schema` chunk, built separately from the main bundle and loaded on
 * demand, as the configuration JSON schema and its validator are only needed once the configuration
 * has changed since it last passed, see `validateSchemaIfChanged()`. The configuration editor
 * shares the schema with it. The modules they share with the rest of the app come from the main
 * bundle, see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=config-schema';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { getConfigSchemas, validateConfigSchema } from '$lib/services/config/schema';

registerChunkStrings(strings);
