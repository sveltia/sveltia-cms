import { LocalStorage } from '@sveltia/utils/storage';
import { stripSlashes } from '@sveltia/utils/string';
import equal from 'fast-deep-equal';

import { parseConfigText } from '$lib/services/config/loader';
import { getActivePendingConfigText } from '$lib/services/config/pending';

/**
 * @import { ConfigFileSource } from '$lib/services/config/source';
 */

/**
 * A configuration file found in the repository.
 * @typedef {object} LocatedConfigFile
 * @property {string} path File path, relative to the project’s root directory.
 * @property {string} text File content.
 * @property {boolean} matched Whether the file holds the configuration the site serves. A file
 * that doesn’t may be a copy, e.g. in the build output, or hold a change that hasn’t been deployed
 * yet.
 * @property {boolean} [remembered] Whether the file is at the remembered path: it has been found to
 * hold that configuration, or saved with the configuration editor. Only told by
 * {@link locateConfigFile}.
 */

/**
 * Folders whose files most frameworks and static site generators copy to the site as they are,
 * which is where the configuration file is kept, starting with the repository root, then the most
 * common ones. See the “Common static folder names” in the documentation.
 */
export const STATIC_FOLDERS = [
  '',
  'public',
  'static',
  'src',
  'docs',
  'docs/public',
  'content',
  'source',
  'files',
  'src/public',
  'docs/.vuepress/public',
  '.vuepress/public',
];

/**
 * The deepest the path a configuration file is served at is looked for in the repository: the
 * file and the folders above it. Any folder above those is taken as part of the site’s base path,
 * e.g. the repository name of a GitHub Pages project site.
 */
const MAX_PATH_SEGMENTS = 3;

/**
 * Local storage key of the paths of the configuration files found before, keyed by the URL they’re
 * served at.
 */
export const CONFIG_FILE_PATHS_STORAGE_KEY = 'sveltia-cms.config-file-paths';

/**
 * Decode a URL path segment, leaving it as it is if it’s malformed.
 * @param {string} segment Segment.
 * @returns {string} Decoded segment.
 */
const decodeSegment = (segment) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/**
 * Get the paths in the repository the configuration file served at the given URL is likely kept at,
 * the likeliest first. The site may be served from a subfolder, e.g. `/my-repo/admin/config.yml` on
 * a GitHub Pages project site, so the path is tried with fewer and fewer of its leading folders, in
 * each of the {@link STATIC_FOLDERS}. A path is listed once, where it’s first likely.
 * @param {string} url Absolute URL of the configuration file.
 * @returns {string[]} File paths, relative to the project’s root directory.
 */
export const getCandidatePaths = (url) => {
  const segments = new URL(url).pathname
    .split('/')
    .filter(Boolean)
    .map(decodeSegment)
    // A segment that would lead out of the folder, or that a path can’t hold, can’t be followed
    .filter((segment) => segment !== '.' && segment !== '..' && !segment.includes('/'))
    .slice(-MAX_PATH_SEGMENTS);

  // `Set` keeps the first of the same paths, in insertion order
  return [
    ...new Set(
      segments.flatMap((_segment, index) => {
        const suffix = segments.slice(index).join('/');

        return STATIC_FOLDERS.map((folder) => (folder ? `${folder}/${suffix}` : suffix));
      }),
    ),
  ];
};

/**
 * Parsed configurations of the served files, which are compared with every file read while the
 * configuration file is looked for, so each is only parsed once.
 * @type {WeakMap<ConfigFileSource, { text: string, parsed: { config: any } | undefined }>}
 */
const parsedSources = new WeakMap();

/**
 * Parse the configuration the site serves, once for each file.
 * @param {ConfigFileSource} source The configuration file the site serves.
 * @returns {{ config: any } | undefined} Parsed configuration, or `undefined` if it can’t be
 * parsed.
 */
const parseSource = (source) => {
  const { text, type } = source;
  const cached = parsedSources.get(source);

  if (cached?.text === text) {
    return cached.parsed;
  }

  /** @type {{ config: any } | undefined} */
  let parsed;

  try {
    parsed = { config: parseConfigText(text, type) };
  } catch {
    parsed = undefined;
  }

  parsedSources.set(source, { text, parsed });

  return parsed;
};

/**
 * Check whether a file in the repository holds the configuration the site serves: the same text, or
 * the same configuration written differently, or the change saved with the configuration editor
 * that is used until it’s deployed.
 * @param {string} text File content.
 * @param {ConfigFileSource} source The configuration file the site serves.
 * @returns {boolean} Result.
 */
export const isSameConfig = (text, source) => {
  if (text === source.text || text === getActivePendingConfigText()) {
    return true;
  }

  const parsedSource = parseSource(source);

  if (!parsedSource) {
    return false;
  }

  try {
    return equal(parseConfigText(text, source.type), parsedSource.config);
  } catch {
    return false;
  }
};

/**
 * Get the paths of the configuration files found before.
 * @returns {Promise<Record<string, string>>} Paths, keyed by the URL the file is served at.
 */
const getRememberedPaths = async () => {
  try {
    const paths = await LocalStorage.get(CONFIG_FILE_PATHS_STORAGE_KEY);

    return paths && typeof paths === 'object' ? paths : {};
  } catch {
    return {};
  }
};

/**
 * Remember where the configuration file served at the given URL is kept, so it’s found right away
 * next time.
 * @param {string} url Absolute URL of the configuration file.
 * @param {string} path File path, relative to the project’s root directory.
 */
export const rememberConfigFilePath = async (url, path) => {
  try {
    await LocalStorage.set(CONFIG_FILE_PATHS_STORAGE_KEY, {
      ...(await getRememberedPaths()),
      [url]: path,
    });
  } catch {
    // Storage is not available
  }
};

/**
 * Normalize a file path entered by the user: without leading and trailing slashes, and without a
 * leading `./`.
 * @param {string} path File path.
 * @returns {string | undefined} Normalized path, or `undefined` if it’s empty or leads out of the
 * project’s root directory.
 */
export const normalizeEnteredPath = (path) => {
  const normalized = stripSlashes(path.trim()).replace(/^(?:\.\/)+/, '');
  const segments = normalized.split('/');

  if (!normalized || segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    return undefined;
  }

  return normalized;
};

/**
 * Read a file in the repository that may hold the configuration.
 * @param {string} path File path, relative to the project’s root directory.
 * @param {object} context Context.
 * @param {ConfigFileSource} context.source The configuration file the site serves.
 * @param {(path: string) => Promise<string | undefined>} context.fetchFileText Function to read a
 * file in the repository.
 * @returns {Promise<LocatedConfigFile | undefined>} File, or `undefined` if it doesn’t exist or
 * can’t be read.
 */
export const readConfigFile = async (path, { source, fetchFileText }) => {
  /** @type {string | undefined} */
  let text;

  try {
    text = await fetchFileText(path);
  } catch {
    return undefined;
  }

  return text === undefined ? undefined : { path, text, matched: isSameConfig(text, source) };
};

/**
 * Find the source of a file that may be a copy in the build output. Hugo, Gatsby, Zola and Nuxt 2
 * copy the files in `static` to `public` when the site is built, so with the local backend, a copy
 * there, which matches the served configuration as well, is found before the file it was copied
 * from. Other frameworks keep their source files in `public`, and have no `static` folder.
 * @param {LocatedConfigFile} file File found in `public`, or anywhere else.
 * @param {object} context Context.
 * @param {ConfigFileSource} context.source The configuration file the site serves.
 * @param {(path: string) => Promise<string | undefined>} context.fetchFileText Function to read a
 * file in the repository.
 * @returns {Promise<LocatedConfigFile | undefined>} File in `static`, or `undefined` if the file
 * isn’t in `public`, or there is no such file in `static`.
 */
const findSourceOfBuildCopy = async ({ path }, context) =>
  path.startsWith('public/')
    ? readConfigFile(`static/${path.slice('public/'.length)}`, context)
    : undefined;

/**
 * How many of the likely paths are read at once. With a Git backend, reading a missing file takes a
 * few requests, and the file is usually at one of the first paths, so they’re read in small batches
 * rather than all at once.
 */
const READ_BATCH_SIZE = 6;

/**
 * Find the configuration file the site serves in the repository. The CMS only knows the URL the
 * file is served at, so it’s looked for where it was found before, then at the likely paths, see
 * {@link getCandidatePaths}, which are read a few at a time, see {@link READ_BATCH_SIZE}, the
 * likeliest first. A file holding the served configuration is taken, and its path remembered, so
 * it’s found right away next time; failing that, the first file found at a likely path, which may
 * hold a change that hasn’t been deployed yet.
 * @param {object} args Arguments.
 * @param {ConfigFileSource} args.source The configuration file the site serves.
 * @param {(path: string) => Promise<string | undefined>} args.fetchFileText Function to read a file
 * in the repository.
 * @returns {Promise<LocatedConfigFile | undefined>} File, or `undefined` if none is found.
 */
export const locateConfigFile = async ({ source, fetchFileText }) => {
  const context = { source, fetchFileText };
  const storedPath = (await getRememberedPaths())[source.url];

  // Checked like an entered path, as anything can be stored
  const rememberedPath =
    typeof storedPath === 'string' ? normalizeEnteredPath(storedPath) : undefined;

  /** @type {LocatedConfigFile | undefined} */
  let unmatched;

  if (rememberedPath) {
    const file = await readConfigFile(rememberedPath, context);

    if (file) {
      return { ...file, remembered: true };
    }
  }

  const paths = getCandidatePaths(source.url);

  for (let index = 0; index < paths.length; index += READ_BATCH_SIZE) {
    // eslint-disable-next-line no-await-in-loop
    const files = await Promise.all(
      paths.slice(index, index + READ_BATCH_SIZE).map((path) => readConfigFile(path, context)),
    );

    // The first match in the order of the paths, whichever was read first
    const matched = files.find((file) => file?.matched);

    if (matched) {
      // eslint-disable-next-line no-await-in-loop
      const file = (await findSourceOfBuildCopy(matched, context)) ?? matched;

      // eslint-disable-next-line no-await-in-loop
      await rememberConfigFilePath(source.url, file.path);

      return { ...file, remembered: true };
    }

    unmatched ??= files.find(Boolean);
  }

  return unmatched;
};
