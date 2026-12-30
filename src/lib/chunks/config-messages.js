/**
 * Entry point of the `config-messages` chunk, built separately from the main bundle and loaded on
 * demand, as the messages of configuration errors and warnings are only needed if the configuration
 * has any, see `loadConfigMessages()`. It only registers the English strings, which the main bundle
 * leaves out of a build.
 */
import strings from '$lib/locales/en-US.yaml?chunk=config-messages';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

registerChunkStrings(strings);
