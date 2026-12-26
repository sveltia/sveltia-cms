import { dependencies, UNPKG_BASE_URL, version } from '$lib/services/app';
import { BUNDLED_MARKER_ICON_URL, BUNDLED_MODULE_LOADERS } from '$lib/services/app/bundled-modules';
import { offline } from '$lib/services/app/connectivity';
import { NetworkError } from '$lib/services/utils/networking';

/**
 * Get the URL of the script the CMS was loaded from, which has to be called while the script is
 * running. `document.currentScript` is only set for a classic script, which the IIFE build is; the
 * ES module build has `import.meta.url` instead, which the bundler turns into `undefined` in the
 * IIFE build. Neither is available if the IIFE is given `type="module"`, which the CMS warns
 * against but still starts with, so the `<script>` element is looked up in that case.
 * @param {string | undefined} moduleURL `import.meta.url` of the module.
 * @returns {string | undefined} URL, if found.
 */
export const findScriptURL = (moduleURL) => {
  if (typeof document === 'undefined') {
    return moduleURL;
  }

  return (
    /** @type {HTMLScriptElement | null} */ (document.currentScript)?.src ||
    moduleURL ||
    /** @type {HTMLScriptElement | null} */ (
      document.querySelector('script[src$="/sveltia-cms.js"]')
    )?.src
  );
};

/**
 * URL of the script the CMS was loaded from.
 */
const scriptURL = findScriptURL(import.meta.url);

/**
 * Get the UNPKG CDN URL for the given dependency.
 * @param {string} name Dependency name.
 * @returns {string} URL.
 */
export const getUnpkgURL = (name) => {
  const url = `https://unpkg.com/${name}`;
  const libVersion = /** @type {Record<string, string>} */ (dependencies)[name]?.replace(/^\D/, '');

  return libVersion ? `${url}@${libVersion}` : url;
};

/**
 * Get the error to throw when a script can’t be loaded. The browser doesn’t tell a lost connection
 * from any other failure to import a module, so it’s only taken for a network error when the user
 * is known to be offline. Importing the same URL again works once they’re back online.
 * @param {string} name What couldn’t be loaded.
 * @param {unknown} error Error thrown by the import.
 * @returns {unknown} A {@link NetworkError} if the user is offline, or the given error otherwise.
 */
const toLoadError = (name, error) =>
  offline.current ? new NetworkError(`Failed to load ${name}.`, { cause: error }) : error;

/**
 * Load an ES module of a third-party library from UNPKG.
 * @param {string} library Library name.
 * @param {string} path Absolute path of the module file to be loaded without the leading slash.
 * @returns {Promise<any>} Module.
 * @throws {Error} If the module can’t be loaded. It’s a {@link NetworkError} if the user is
 * offline.
 */
export const loadModule = async (library, path) => {
  try {
    // The npm build has no fallback to UNPKG: webpack would take the variable specifier as a
    // request to bundle every file in the package
    return await (import.meta.env.NPM_BUILD
      ? BUNDLED_MODULE_LOADERS[library]()
      : import(/* @vite-ignore */ `${getUnpkgURL(library)}/${path}`));
  } catch (ex) {
    throw toLoadError(`the ${library} library`, ex);
  }
};

/**
 * Get the URL of the Leaflet map marker icon, which is bundled with the npm build as an asset.
 * @returns {Promise<string>} URL.
 */
export const getLeafletMarkerIconURL = async () =>
  BUNDLED_MARKER_ICON_URL ?? `${getUnpkgURL('leaflet')}/dist/images/marker-icon-2x.png`;

/**
 * Hosts of the npm CDNs the CMS is typically loaded from, which serve the latest release when a URL
 * has no version.
 */
const NPM_CDN_HOSTS = ['unpkg.com', 'cdn.jsdelivr.net'];

/**
 * Parse the URL of the CMS script if it’s a CDN URL of the package without the exact version, e.g.
 * `https://unpkg.com/@sveltia/cms/dist/sveltia-cms.js` or
 * `https://cdn.jsdelivr.net/npm/@sveltia/cms@0/dist/sveltia-cms.js`. Such a URL serves the latest
 * matching release. A version range or tag counts on any host, as only a CDN would serve one, but a
 * URL without a version only on a known CDN, as a self-hosted copy can be anywhere, e.g. in
 * `node_modules/@sveltia/cms/dist`.
 * @param {string} url Script URL.
 * @returns {{ url: URL, packagePath: string, versionSpec?: string, filePath: string } | undefined}
 * Parsed URL with its parts, or `undefined` if it’s pinned to the running version or not a CDN URL.
 */
const parseUnpinnedScriptURL = (url) => {
  const parsedURL = new URL(url);
  const match = parsedURL.pathname.match(/^(.*\/@sveltia\/cms)(?:@([^/]*))?(\/.*)$/);

  if (!match) {
    return undefined;
  }

  const [, packagePath, versionSpec, filePath] = match;

  if (
    versionSpec === version ||
    (versionSpec === undefined && !NPM_CDN_HOSTS.includes(parsedURL.host))
  ) {
    return undefined;
  }

  return { url: parsedURL, packagePath, versionSpec, filePath };
};

/**
 * Pin the URL of the CMS script to the running version if it’s a CDN URL of the package without the
 * exact version (see {@link parseUnpinnedScriptURL}). Such a URL serves the latest matching
 * release, so a chunk resolved against it could come from a newer release than the script, e.g.
 * one cached in the browser from before the release.
 * @param {string} url Script URL.
 * @returns {string} Pinned URL, or the given one if it’s already pinned or not a CDN URL.
 */
const pinScriptURL = (url) => {
  const parsed = parseUnpinnedScriptURL(url);

  if (!parsed) {
    return url;
  }

  const { url: pinnedURL, packagePath, filePath } = parsed;

  // Only replace the path, so that the host stays the same whatever the path looks like
  pinnedURL.pathname = `${packagePath}@${version}${filePath}`;

  return pinnedURL.href;
};

/**
 * Get the version the CDN resolves the URL of the CMS script with, if it’s not pinned to the
 * running version (see {@link parseUnpinnedScriptURL}), so a reload may load a newer release.
 * @param {string} [url] Script URL. Defaults to the running script’s URL, if known.
 * @returns {string | undefined} Version range or tag as it appears in the URL, e.g. `^1` (which
 * may be percent-encoded) or `latest`, an empty string for a URL without a version, which serves
 * the latest release, or `undefined` if the URL is pinned, not a CDN URL or unknown, e.g. with the
 * npm package bundled into a site.
 */
export const getScriptVersionSpec = (url = scriptURL) => {
  const parsed = url ? parseUnpinnedScriptURL(url) : undefined;

  return parsed ? (parsed.versionSpec ?? '') : undefined;
};

/**
 * Get the URLs a chunk of the CMS bundle can be loaded from, in order of preference: next to the
 * script the CMS itself was loaded from — which is where the npm package and the CDNs have it — and
 * failing that, the same release on UNPKG, for a site that only copied the main script. A CDN URL
 * without the exact version is pinned to the running version first, so that the chunk comes from
 * the same release as the script.
 * @param {string} name Chunk name, e.g. `react-dom`.
 * @param {string} [base] URL of the CMS script, to resolve the sibling against. Defaults to the
 * running script’s URL, if known.
 * @returns {string[]} URLs.
 */
export const getChunkURLs = (name, base = scriptURL) => {
  const fileName = `chunks/${name}.js`;
  const fallback = `${UNPKG_BASE_URL}@${version}/dist/${fileName}`;

  if (!base) {
    return [fallback];
  }

  const sibling = new URL(fileName, pinScriptURL(base)).href;

  // Loaded from UNPKG in the first place, the two are the same
  return sibling === fallback ? [fallback] : [sibling, fallback];
};

/**
 * Source entry of each chunk, keyed by chunk name: the file name of an entry in `src/lib/chunks`.
 * For the development server, which serves the app as source modules rather than a built bundle,
 * there’s no built chunk next to the script, so the entry is imported through Vite instead; the npm
 * build leaves the entries to the consumer’s bundler likewise. Empty in a CDN build, where this is
 * removed along with the imports, so the chunks stay out of the bundle.
 * @type {Record<string, () => Promise<any>>}
 */
const devChunkLoaders =
  import.meta.env.DEV || import.meta.env.NPM_BUILD
    ? Object.fromEntries(
        Object.entries(import.meta.glob(['$lib/chunks/*.js', '!$lib/chunks/constants.js'])).map(
          ([path, loader]) => [path.replace(/^.*\/|\.js$/g, ''), loader],
        ),
      )
    : /* v8 ignore next */ {};

/**
 * Load a chunk of the CMS bundle: a part of the app that’s built separately and only fetched when
 * it’s needed, such as `react-dom` for the Netlify/Decap CMS-compatible API, `qrcode` for the
 * mobile sign-in dialog and the QR Code panel, `git` for the local backend’s Git commits, `gitlab`
 * and `gitea` for those backends, `map` for the Map field, `fs` for the local and test backends,
 * `assets` for the Asset Library, `config-schema` for validating the configuration, or
 * `cloud-storage` for the cloud storage services.
 * @param {string} name Chunk name, e.g. `react-dom`.
 * @returns {Promise<any>} Module.
 * @throws {Error} If the chunk can’t be loaded from any location. It’s a {@link NetworkError} if
 * the user is offline.
 */
export const loadChunk = async (name) => {
  /** @type {unknown} */
  let lastError;

  if (import.meta.env.NPM_BUILD || name in devChunkLoaders) {
    try {
      return await devChunkLoaders[name]();
    } catch (ex) {
      throw toLoadError(`the ${name} chunk`, ex);
    }
  }

  // eslint-disable-next-line no-restricted-syntax
  for (const url of getChunkURLs(name)) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await import(/* @vite-ignore */ url);
    } catch (error) {
      lastError = error;
    }
  }

  throw toLoadError(
    `the ${name} chunk`,
    new Error(`Failed to load the ${name} chunk.`, { cause: lastError }),
  );
};
