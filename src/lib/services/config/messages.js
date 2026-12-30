import { _ } from '@sveltia/i18n';

import { createChunkModule, loadChunkWithin } from '$lib/services/app/chunks';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 */

/**
 * How long to wait for the chunk, in milliseconds. The CMS doesn’t start until the configuration
 * has been checked.
 */
const LOAD_TIMEOUT = 5000;
/**
 * Loader of the chunk holding the English strings of configuration errors and warnings.
 */
const messagesChunk = createChunkModule('config-messages');

/**
 * Whether messages have been collected without their strings, as a build leaves the strings out of
 * the main bundle until {@link loadConfigMessages} is called. They’re all there in development and
 * in tests, which aren’t split.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @returns {boolean} Result.
 */
export const lacksConfigMessages = ({ errors, warnings }) =>
  !!import.meta.env.VITE_SPLIT_STRINGS &&
  !messagesChunk.loaded.current &&
  !!(errors.size || warnings.size);

/**
 * Load the strings of configuration errors and warnings.
 * @returns {Promise<boolean>} Whether they’re loaded.
 */
export const loadConfigMessages = async () => {
  try {
    await loadChunkWithin(messagesChunk, {
      timeout: LOAD_TIMEOUT,
      timeoutMessage: 'The configuration messages are taking too long to load.',
    });

    return true;
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.warn('The configuration messages can’t be loaded', ex);

    return false;
  }
};

/**
 * Replace the messages made without their strings, so a user never sees a key: the errors with one
 * saying that the details are missing, and the warnings with nothing.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const replaceUntranslatedMessages = ({ errors, warnings }) => {
  warnings.clear();

  if (errors.size) {
    errors.clear();
    errors.add(_('config.error.details_unavailable'));
  }
};
