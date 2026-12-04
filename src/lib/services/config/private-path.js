import { CONFIG_FILE_TYPES } from '$lib/services/config/constants';
import { stripLeadingDotSlash } from '$lib/services/utils/file';

/**
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * Check the path given with the `private_config` backend option, and tell the format of the file.
 * The path is relative to the project’s root directory, and can’t climb out of it, as the backends
 * only read files within it.
 * @param {string} path Path, as configured.
 * @returns {{ path: string, type: string } | undefined} The path without a leading `./`, and the
 * MIME type of the file, or `undefined` if the path is invalid or its extension isn’t supported.
 */
export const parsePrivateConfigPath = (path) => {
  const normalized = stripLeadingDotSlash(path.trim());
  const segments = normalized.split('/');

  if (
    normalized.startsWith('/') ||
    normalized.includes('\\') ||
    segments.some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    return undefined;
  }

  const fileName = /** @type {string} */ (segments.at(-1));
  const dotIndex = fileName.lastIndexOf('.');

  // A file name that is all extension, e.g. `.yml`, is a hidden file without one
  const type =
    dotIndex > 0 ? CONFIG_FILE_TYPES.get(fileName.slice(dotIndex + 1).toLowerCase()) : undefined;

  return type ? { path: normalized, type } : undefined;
};

/**
 * Get the private configuration file the given configuration points to.
 * @param {CmsConfig | Record<string, any> | undefined} config Raw CMS configuration.
 * @returns {{ path: string, type: string } | undefined} The path and the MIME type of the file, or
 * `undefined` if the `private_config` backend option isn’t set or is invalid, which the parser
 * reports.
 */
export const getPrivateConfigFile = (config) => {
  const path = /** @type {any} */ (config)?.backend?.private_config;

  return typeof path === 'string' ? parsePrivateConfigPath(path) : undefined;
};
