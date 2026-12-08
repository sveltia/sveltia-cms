import { getHash } from '@sveltia/utils/crypto';
import { LocalStorage } from '@sveltia/utils/storage';
import equal from 'fast-deep-equal';

import { parseConfigText } from '$lib/services/config/loader';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { ConfigFileSource } from '$lib/services/config/source';
 */

/**
 * A configuration file saved with the configuration editor to a Git repository, which the site
 * keeps serving an earlier version of until the change is deployed. It’s used in its place in the
 * meantime, so the change takes effect as soon as it’s saved.
 * @typedef {object} PendingConfig
 * @property {string} url Absolute URL the configuration file is served at.
 * @property {string[]} baseHashes Hashes of the versions of the file the site may still serve
 * until the change is deployed: the one the first pending change was made to, and those saved since
 * then, which may be deployed one after another.
 * @property {string} text New file content.
 * @property {number} savedAt When the change was saved, as a timestamp.
 */

/**
 * Status of the pending configuration for the configuration loaded last: `pending` while it’s used
 * in place of the file the site serves, `discarded` when it has been dropped because the file was
 * changed some other way in the meantime, `failed` when it has been dropped because it has
 * errors the configuration editor couldn’t tell, e.g. a folder outside the root directory, and
 * `waiting` while it isn’t used because it changes the `backend` option, until it’s deployed.
 * @type {{ current: 'none' | 'pending' | 'discarded' | 'failed' | 'waiting' }}
 */
export const pendingConfigStatus = createRawState('none');

/**
 * File content of the pending configuration in use, if any.
 * @type {string | undefined}
 */
let activePendingText = undefined;

/**
 * Get the file content of the pending configuration in use, which the repository holds while the
 * site still serves an earlier version.
 * @returns {string | undefined} File content, or `undefined` if no pending configuration is used.
 */
export const getActivePendingConfigText = () => activePendingText;

/**
 * Local storage key of the pending configuration.
 */
export const PENDING_CONFIG_STORAGE_KEY = 'sveltia-cms.pending-config';

/**
 * How long a pending configuration is used for at most, in milliseconds: a day. A deployment that
 * takes longer has most likely failed, and the site’s file is used again.
 */
export const PENDING_CONFIG_MAX_AGE = 24 * 60 * 60 * 1000;

/**
 * Read the pending configuration.
 * @returns {Promise<PendingConfig | undefined>} Configuration, or `undefined` if there is none or
 * it can’t be read.
 */
const readPendingConfig = async () => {
  try {
    const pending = await LocalStorage.get(PENDING_CONFIG_STORAGE_KEY);

    if (
      typeof pending?.url === 'string' &&
      Array.isArray(pending.baseHashes) &&
      pending.baseHashes.every((/** @type {unknown} */ hash) => typeof hash === 'string') &&
      typeof pending.text === 'string' &&
      typeof pending.savedAt === 'number'
    ) {
      return pending;
    }
  } catch {
    // Storage is not available
  }

  return undefined;
};

/**
 * Forget the pending configuration.
 */
const clearPendingConfig = async () => {
  try {
    await LocalStorage.delete(PENDING_CONFIG_STORAGE_KEY);
  } catch {
    // Storage is not available
  }
};

/**
 * Drop the pending configuration in use because it couldn’t be applied, so the configuration the
 * site serves is used instead, rather than an error being shown on every load until it expires.
 */
export const dropFailedPendingConfig = async () => {
  await clearPendingConfig();
  activePendingText = undefined;
  pendingConfigStatus.current = 'failed';
};

/**
 * Remember a configuration file saved to a Git repository, so it’s used until the change is
 * deployed. The site may serve another version first: the one in the repository the change was
 * made to, when it hadn’t been deployed yet either, or an earlier change saved with the editor that
 * is still pending, so the new change is still pending then.
 * @param {object} args Arguments.
 * @param {string} args.url Absolute URL the configuration file is served at.
 * @param {string} args.baseText File content the site serves now.
 * @param {string} args.repoText File content in the repository the change was made to.
 * @param {string} args.text New file content.
 */
export const storePendingConfig = async ({ url, baseText, repoText, text }) => {
  const previous = activePendingText === undefined ? undefined : await readPendingConfig();

  const hashes =
    previous?.url === url
      ? [...previous.baseHashes, await getHash(previous.text)]
      : [await getHash(baseText)];

  const baseHashes = [...new Set([...hashes, await getHash(repoText)])];
  /** @type {PendingConfig} */
  const pending = { url, baseHashes, text, savedAt: Date.now() };

  try {
    await LocalStorage.set(PENDING_CONFIG_STORAGE_KEY, pending);
  } catch {
    // Storage is not available or full. The change has been saved, so it shows once deployed
  }
};

/**
 * Get the configuration to use in place of the one the site serves, if a change saved with the
 * configuration editor hasn’t been deployed yet. The pending configuration is dropped once the site
 * serves it, once it’s too old, or when the site serves a file that is none of the versions it
 * may serve in the meantime, as when the file was changed some other way. A pending configuration
 * that changes the `backend` option is never used, so nothing kept in the browser can point the
 * CMS at another repository or sign-in server. It’s kept until then, so the user can be told why
 * the changes they saved don’t show yet.
 * @param {ConfigFileSource | undefined} source The configuration file the site serves, if the
 * configuration comes from a single file.
 * @param {Record<string, any>} servedConfig Configuration parsed from that file.
 * @returns {Promise<Record<string, any> | undefined>} Pending configuration, or `undefined` if
 * there is none to use.
 */
export const getPendingConfig = async (source, servedConfig) => {
  pendingConfigStatus.current = 'none';
  activePendingText = undefined;

  const pending = await readPendingConfig();

  if (!pending) {
    return undefined;
  }

  // A configuration saved long ago is dropped, whichever file it was saved for
  if (Date.now() - pending.savedAt > PENDING_CONFIG_MAX_AGE) {
    await clearPendingConfig();

    return undefined;
  }

  // A configuration saved for another file is kept for when that file is loaded
  if (!source || pending.url !== source.url) {
    return undefined;
  }

  const servedHash = await getHash(source.text);

  if (servedHash === (await getHash(pending.text))) {
    // Deployed
    await clearPendingConfig();

    return undefined;
  }

  if (!pending.baseHashes.includes(servedHash)) {
    await clearPendingConfig();
    pendingConfigStatus.current = 'discarded';

    return undefined;
  }

  /** @type {Record<string, any>} */
  let config;

  try {
    config = parseConfigText(pending.text, source.type);
  } catch {
    await clearPendingConfig();

    return undefined;
  }

  if (!equal(config.backend, servedConfig.backend)) {
    pendingConfigStatus.current = 'waiting';

    return undefined;
  }

  pendingConfigStatus.current = 'pending';
  activePendingText = pending.text;

  return config;
};
