import { backend } from '$lib/services/backends';
import { getConfigEditBlocker } from '$lib/services/config/editor/blocker';
import { hasComments, hasYAMLAliases } from '$lib/services/config/editor/format';
import { copyOrigin } from '$lib/services/config/editor/migration/origins';
import { loadConfigParser, parseConfigText } from '$lib/services/config/loader';
import { locateConfigFile, readConfigFile } from '$lib/services/config/locator';
import { getSingleConfigFileSource } from '$lib/services/config/source';

/**
 * @import { ConfigEditBlocker } from '$lib/services/config/editor/blocker';
 * @import { LocatedConfigFile } from '$lib/services/config/locator';
 * @import { ConfigFileSource } from '$lib/services/config/source';
 */

/**
 * What the configuration editor can do with the configuration file.
 * @typedef {{ status: 'blocked', blocker: ConfigEditBlocker }
 * | { status: 'not_found', source: ConfigFileSource, path?: string }
 * | { status: 'aliases' | 'invalid' | 'load_failed', source: ConfigFileSource,
 * file: LocatedConfigFile }
 * | { status: 'ready', source: ConfigFileSource, file: LocatedConfigFile,
 * config: Record<string, any>, hasComments: boolean }} ConfigEditorSession
 */

/**
 * Check whether a configuration file is written in YAML, which is the default type.
 * @param {string} type MIME type.
 * @returns {boolean} Result.
 */
const isYAML = (type) => type !== 'application/json' && type !== 'application/toml';

/**
 * Get the function that reads a file in the repository with the current backend.
 * @returns {(path: string) => Promise<string | undefined>} Function.
 */
const getFileReader = () =>
  /** @type {(path: string) => Promise<string | undefined>} */ (backend.current?.fetchFileText);

/**
 * Copy a configuration for editing. Unlike `structuredClone()`, it keeps an object other than a
 * plain object or an array as it is, e.g. a TOML date, which then compares equal to the original
 * and is written back the way it was read. The ID that `markOrigins()` gives an object is kept
 * as well.
 * @param {any} value Configuration, or a value in it.
 * @returns {any} Copy.
 */
export const cloneConfig = (value) => {
  if (Array.isArray(value)) {
    return value.map(cloneConfig);
  }

  if (value?.constructor === Object) {
    return copyOrigin(
      value,
      Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneConfig(item)])),
    );
  }

  return value;
};

/**
 * Prepare a configuration file found in the repository for editing.
 * @param {ConfigFileSource} source The configuration file the site serves.
 * @param {LocatedConfigFile} file The file in the repository.
 * @returns {Promise<ConfigEditorSession>} Session.
 */
export const prepareConfigFile = async (source, file) => {
  const { type } = source;

  if (isYAML(type) && hasYAMLAliases(file.text)) {
    return { status: 'aliases', source, file };
  }

  // Loaded along with the served file, which has the same format, but it may have been dropped
  // since, e.g. in a test, so it’s loaded again, which may fail when the user is offline
  try {
    await loadConfigParser(type);
  } catch {
    return { status: 'load_failed', source, file };
  }

  try {
    const config = /** @type {Record<string, any>} */ (parseConfigText(file.text, type));

    return { status: 'ready', source, file, config, hasComments: hasComments(file.text, type) };
  } catch {
    return { status: 'invalid', source, file };
  }
};

/**
 * Start editing the configuration: check that it can be edited, then find its file in the
 * repository and read it.
 * @returns {Promise<ConfigEditorSession>} Session.
 */
export const openConfigFile = async () => {
  const blocker = getConfigEditBlocker();

  if (blocker) {
    return { status: 'blocked', blocker };
  }

  const source = /** @type {ConfigFileSource} */ (getSingleConfigFileSource());
  const file = await locateConfigFile({ source, fetchFileText: getFileReader() });

  return file ? prepareConfigFile(source, file) : { status: 'not_found', source };
};

/**
 * Use the configuration file at the path the user has entered, when it couldn’t be found.
 * @param {ConfigFileSource} source The configuration file the site serves.
 * @param {string} path File path, relative to the project’s root directory.
 * @returns {Promise<ConfigEditorSession>} Session, which is `not_found` with the path if there is
 * no file at the path.
 */
export const openConfigFileAt = async (source, path) => {
  const file = await readConfigFile(path, { source, fetchFileText: getFileReader() });

  return file ? prepareConfigFile(source, file) : { status: 'not_found', source, path };
};
