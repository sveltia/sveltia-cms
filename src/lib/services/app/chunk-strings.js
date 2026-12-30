import { addMessages } from '@sveltia/i18n';

/**
 * Register the English strings a chunk entry has imported with `en-US.yaml?chunk=<name>`, which a
 * build leaves out of the main bundle, see `scripts/vite/chunk-strings.js`. The other locales have
 * them in their own files, loaded from the CDN. The development server and the tests aren’t split,
 * so there is nothing to register then.
 * @param {Record<string, any>} strings Messages.
 */
export const registerChunkStrings = (strings) => {
  if (Object.keys(strings).length) {
    addMessages('en-US', strings);
  }
};
