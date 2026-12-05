/**
 * A configuration file as the CMS has loaded it.
 * @typedef {object} ConfigFileSource
 * @property {string} url Absolute URL of the file, without the parameter added to avoid caching.
 * @property {string} type MIME type, e.g. `application/yaml`.
 * @property {string} text File content.
 */

/**
 * Where the current configuration comes from: the configuration files loaded, in order, and whether
 * a configuration object was given with `CMS.init()` as well. The configuration editor can only
 * write the configuration back when it comes from a single file.
 * @type {{ files: ConfigFileSource[], manual: boolean }}
 */
export const configSource = { files: [], manual: false };

/**
 * Forget the configuration files loaded before, as a new configuration is being loaded.
 * @param {object} [options] Options.
 * @param {boolean} [options.manual] Whether a configuration object is given with `CMS.init()`.
 */
export const resetConfigSource = ({ manual = false } = {}) => {
  configSource.files = [];
  configSource.manual = manual;
};

/**
 * Record a configuration file the CMS has loaded.
 * @param {ConfigFileSource} file File.
 */
export const addConfigFileSource = (file) => {
  configSource.files.push(file);
};

/**
 * Get the configuration file the current configuration entirely comes from.
 * @returns {ConfigFileSource | undefined} File, or `undefined` if the configuration comes from
 * several files, or a configuration object has been given with `CMS.init()`.
 */
export const getSingleConfigFileSource = () =>
  !configSource.manual && configSource.files.length === 1 ? configSource.files[0] : undefined;
