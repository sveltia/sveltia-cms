import deepmerge from '@fastify/deepmerge';
import { _ } from '@sveltia/i18n';

import { cmsConfigErrors } from '$lib/services/config';
import { applyRawConfig, getConfigErrors, getPublicRawConfig } from '$lib/services/config/init';
import { loadConfigParser, parseConfigText } from '$lib/services/config/loader';
import { getPrivateConfigFile } from '$lib/services/config/private-path';
import { awaitLater } from '$lib/services/utils/scheduling';

/**
 * @import { BackendService } from '$lib/types/private';
 */

/**
 * Deep merge two config objects, concatenating arrays, as with a configuration given with
 * `CMS.init()`.
 */
const merge = deepmerge();
/**
 * Options a private configuration file can’t set, as they’re needed before it’s read.
 */
const PUBLIC_ONLY_OPTIONS = ['backend', 'load_config_file'];
/**
 * Whether a private configuration file has been applied, or has failed to be, in this session, so
 * the public configuration has to be applied again when the user signs out.
 */
let privateConfigApplied = false;

/**
 * Apply the public configuration again, without the private configuration file. It has loaded
 * before, so it’s only an unexpected failure that’s reported.
 */
const restorePublicConfig = async () => {
  try {
    await applyRawConfig(/** @type {Record<string, any>} */ (getPublicRawConfig()), {
      partial: true,
    });
  } catch (/** @type {any} */ ex) {
    cmsConfigErrors.current = getConfigErrors(ex);
  }
};

/**
 * Read the private configuration file the `private_config` backend option points to, with the
 * credentials of the user who has just signed in, and merge it into the public configuration. It
 * has to be done before the files are fetched, as the collections tell which files to fetch.
 * Errors in the file are shown like those of the public configuration, which is applied again so
 * the content model of a broken file isn’t used.
 * @param {BackendService} backend Backend the user has signed in to.
 * @param {object} [options] Options.
 * @param {() => boolean} [options.isStale] Function telling whether the user has signed out in the
 * meantime, which discards the file.
 * @returns {Promise<boolean>} Whether the CMS can go on to fetch the files: `true` if there is no
 * private configuration file, or it has been applied.
 * @throws {Error} When the file can’t be read, e.g. with an expired token, or doesn’t exist, which
 * the caller handles as a failure to load the other files.
 */
export const loadPrivateConfig = async (backend, { isStale = () => false } = {}) => {
  const publicConfig = getPublicRawConfig();
  const file = getPrivateConfigFile(publicConfig);

  if (!publicConfig || !file) {
    return true;
  }

  const { path, type } = file;
  // The TOML parser is fetched separately. Start loading it along with the file rather than after,
  // so it doesn’t take another round trip; a failure is reported below, once the file has been read
  const parserLoading = awaitLater(loadConfigParser(type));
  const text = await backend.fetchFileText?.(path);

  if (isStale()) {
    return false;
  }

  // A Git backend has checked the user’s access to the repository and the branch, where that
  // applies, so the file is missing. That’s reported like a failure to load the other files, which
  // offers to sign in again, rather than as a configuration error, which doesn’t
  if (text === undefined) {
    const message = _('config.error.private_config_not_found', { values: { path } });

    throw new Error(message, { cause: { message } });
  }

  // A failure to load the TOML parser is reported like a failure to read the file, which offers to
  // sign in again
  await parserLoading;

  if (isStale()) {
    return false;
  }

  privateConfigApplied = true;

  try {
    /** @type {Record<string, any>} */
    let privateConfig;

    try {
      privateConfig = parseConfigText(text, type);
    } catch (/** @type {any} */ ex) {
      // The cause is the syntax error, or the file not holding an object
      throw new Error(_('config.error.private_config_parse_failed', { values: { path } }), {
        cause: ex.cause,
      });
    }

    PUBLIC_ONLY_OPTIONS.forEach((option) => {
      if (option in privateConfig) {
        // eslint-disable-next-line no-console
        console.warn(
          `The \`${option}\` option in the private configuration file ${path} is ignored. ` +
            'Set it in the public configuration file instead.',
        );
        delete privateConfig[option];
      }
    });

    await applyRawConfig(merge(publicConfig, privateConfig));

    // The user has signed out while the configuration was being applied
    if (isStale()) {
      await restorePublicConfig();

      return false;
    }

    return true;
  } catch (/** @type {any} */ ex) {
    const errors = getConfigErrors(ex);

    await restorePublicConfig();

    // The errors have been cleared if the user has signed out while the configuration was being
    // applied, and mustn’t come back on the sign-in page
    if (!isStale()) {
      cmsConfigErrors.current = errors;
    }

    return false;
  }
};

/**
 * Go back to the public configuration once the user has signed out, so the content model of the
 * private configuration file isn’t kept in memory, and the next user’s file, which may differ, is
 * read when they sign in. Errors found in the file are cleared as well.
 */
export const resetPrivateConfig = async () => {
  if (!privateConfigApplied) {
    return;
  }

  privateConfigApplied = false;
  cmsConfigErrors.current = [];
  await restorePublicConfig();
};
