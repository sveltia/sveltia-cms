import deepmerge from '@fastify/deepmerge';
import { _ } from '@sveltia/i18n';
import { getPathInfo } from '@sveltia/utils/file';
import { isObject } from '@sveltia/utils/object';

import { DOCS_BASE_URL } from '$lib/services/app';
import {
  DEV_CONFIG_PATH,
  DEV_SITE_URL,
  SCHEMA_COMMENT_PREFIXES,
  SCHEMA_URL,
  SUPPORTED_TYPES,
} from '$lib/services/config/constants';
import { addConfigFileSource } from '$lib/services/config/source';
import { parseTOML, parseYAML } from '$lib/services/contents/file/parse';
import { tomlLibrary } from '$lib/services/contents/file/toml';
import { env } from '$lib/services/user/env.svelte';
import { isSecureURL } from '$lib/services/utils/networking';
import { makeLink } from '$lib/services/utils/string';

/**
 * @typedef {object} ConfigLink
 * @property {string} href File path or URL.
 * @property {string} [type] MIME type.
 */

const LOAD_CONFIG_DOC_URL = `${DOCS_BASE_URL}/api/initialization#providing-a-full-configuration`;
const SCHEMA_TIP_URL = `${DOCS_BASE_URL}/config-basics#validation-and-autocomplete`;
/**
 * Deep merge any number of config objects, concatenating arrays.
 */
const mergeAll = deepmerge({ all: true });
/**
 * Responses of config files requested ahead of time with {@link prefetchCmsConfig}, keyed by the
 * absolute file URL. Each is consumed once by {@link fetchFile}.
 * @type {Map<string, Promise<Response>>}
 */
const prefetchedResponses = new Map();

/**
 * Request the config file at the given URL. A timestamp is appended to the URL to prevent caching
 * issues.
 * @param {URL} url File URL.
 * @returns {Promise<Response>} Response.
 */
const requestFile = (url) => {
  const requestURL = new URL(url);

  requestURL.searchParams.set('_', Date.now().toString());

  return fetch(requestURL);
};

/**
 * Load what parsing a configuration file of the given type takes: the TOML library, which is
 * fetched separately. A file of another type needs nothing.
 * @param {string} type MIME type: one of {@link SUPPORTED_TYPES}.
 * @throws {Error} When the library can’t be loaded, e.g. offline.
 */
export const loadConfigParser = async (type) => {
  if (type === 'application/toml') {
    await tomlLibrary.load();
  }
};

/**
 * Parse the text of a configuration file. A TOML file needs the TOML library loaded first, with
 * {@link loadConfigParser}.
 * @param {string} text File content.
 * @param {string} type MIME type: one of {@link SUPPORTED_TYPES}.
 * @returns {object} Configuration.
 * @throws {Error} When parsing has failed, or the file doesn’t hold an object.
 */
export const parseConfigText = (text, type) => {
  /** @type {unknown} */
  let result;

  try {
    if (type === 'application/json') {
      result = JSON.parse(text);
    } else if (type === 'application/toml') {
      result = parseTOML(text);
    } else {
      result = parseYAML(text, { merge: true, maxAliasCount: -1 });
    }
  } catch (ex) {
    throw new Error(_('config.error.parse_failed'), { cause: ex });
  }

  if (!isObject(result)) {
    throw new Error(_('config.error.parse_failed'), {
      cause: new Error(_('config.error.parse_failed_invalid_object')),
    });
  }

  return /** @type {object} */ (result);
};

/**
 * Get the type of a configuration file the CMS has read: the one its link gives, or else YAML, as
 * which the CMS reads a file linked without a type, unless the file is JSON, which is also YAML: a
 * `.json` file whose text is JSON. The configuration editor has to write such a file back as JSON,
 * and the schema tip has to point to the `$schema` property.
 * @param {URL} url File URL.
 * @param {string | undefined} linkType MIME type its link gives.
 * @param {string} text File content.
 * @returns {string} MIME type.
 */
export const getConfigFileType = (url, linkType, text) => {
  if (linkType) {
    return linkType;
  }

  if (getPathInfo(url.pathname).extension?.toLowerCase() === 'json') {
    try {
      JSON.parse(text);

      return 'application/json';
    } catch {
      // Written in YAML after all
    }
  }

  return 'application/yaml';
};

/**
 * Fetch a single configuration file.
 * @param {object} link Link attributes.
 * @param {string} link.href File path.
 * @param {string} [link.type] MIME type.
 * @param {object} [options] Options.
 * @param {boolean} [options.manualInit] Whether a manual config is provided. This can affect error
 * handling.
 * @param {boolean} [options.showSchemaTip] Whether to show schema help in the browser console.
 * @returns {Promise<object>} Configuration.
 * @throws {Error} When fetching or parsing has failed.
 */
export const fetchFile = async (
  { href, type: linkType },
  { manualInit = false, showSchemaTip } = {},
) => {
  const type = linkType ?? 'application/yaml';
  /** @type {Response} */
  let response;
  /** @type {URL} */
  let url;

  if (!SUPPORTED_TYPES.includes(type)) {
    throw new Error(_('config.error.parse_failed'), {
      cause: new Error(_('config.error.parse_failed_unsupported_type')),
    });
  }

  const fetchErrorKey = manualInit
    ? 'config.error.fetch_failed_with_manual_init'
    : 'config.error.fetch_failed';

  const errorMessage = makeLink(_(fetchErrorKey), LOAD_CONFIG_DOC_URL);
  // The TOML parser is fetched separately. Start loading it along with the file rather than after,
  // so it doesn’t take another round trip; a failure is reported below, once the file has been
  // retrieved, so it’s handled here to avoid an unhandled rejection in the meantime
  const parserLoading = loadConfigParser(type);

  parserLoading.catch(() => {});

  try {
    url = new URL(href, window.location.href);

    const prefetched = prefetchedResponses.get(url.href);

    // A response requested ahead of time is used once, so a later reload of the config is fresh
    prefetchedResponses.delete(url.href);
    response = await (prefetched ?? requestFile(url));
  } catch (ex) {
    throw new Error(errorMessage, { cause: ex });
  }

  const { ok, status } = response;

  if (!ok) {
    throw new Error(errorMessage, {
      cause: new Error(_('config.error.fetch_failed_not_ok', { values: { status } })),
    });
  }

  // A failure to load the TOML parser counts as retrieving the file rather than parsing it
  try {
    await parserLoading;
  } catch (ex) {
    throw new Error(errorMessage, { cause: ex });
  }

  /** @type {string} */
  let text;

  try {
    text = await response.text();
  } catch (ex) {
    throw new Error(_('config.error.parse_failed'), { cause: ex });
  }

  const result = parseConfigText(text, type);
  const fileType = getConfigFileType(url, linkType, text);

  // Remembered for the configuration editor, which writes the file back
  addConfigFileSource({ url: url.href, type: fileType, text });

  const commentPrefix =
    fileType === 'application/toml'
      ? SCHEMA_COMMENT_PREFIXES['application/toml']
      : SCHEMA_COMMENT_PREFIXES['application/yaml'];

  const schemaMissing =
    fileType === 'application/json'
      ? /** @type {Record<string, any>} */ (result).$schema !== SCHEMA_URL
      : !text.includes(`${commentPrefix}${SCHEMA_URL}`);

  if (showSchemaTip && schemaMissing) {
    // eslint-disable-next-line no-console
    console.info(_('config.schema_tip', { values: { link: SCHEMA_TIP_URL } }));
  }

  return result;
};

/**
 * Get the path to the configuration file. Depending on the server or framework configuration, a
 * trailing slash may be removed from the CMS `/admin/` URL. In that case, we need to determine the
 * correct path to the configuration file.
 * @param {string} path Current `location.pathname` starting with a slash, like `/admin/`, `/admin`,
 * or `/admin/index.html`.
 * @returns {string} Path to the configuration file. It’s always on the same origin as the page.
 */
export const getConfigPath = (path) => {
  // Collapse leading slashes, because a path like `//evil.example/` would otherwise resolve to a
  // protocol-relative URL on another host, where anyone could serve a config file that points the
  // backend at their own server and receives the cached token when the CMS signs in automatically
  path = path.replace(/^\/+/, '/');

  // If the path ends with a slash, like `/admin/`, we can safely assume it is a directory and
  // append `config.yml`.
  if (path.endsWith('/')) {
    return `${path}config.yml`;
  }

  const parts = path.split('/');
  const lastPart = parts.pop();

  // If the last part of the path contains a dot, like `/admin/index.html`, we assume it is a file
  // and append `config.yml` to the directory part of the path. For example, `/admin/index.html`
  // becomes `/admin/config.yml`.
  if (lastPart?.includes('.')) {
    return `${parts.join('/')}/config.yml`;
  }

  // If the last part does not contain a dot, we assume it is a directory and append `config.yml`.
  // For example, `/admin` becomes `/admin/config.yml`.
  return `${path}/config.yml`;
};

/**
 * Verify that all provided links are in a secure context. A secure context is defined as either an
 * HTTPS URL or a localhost address.
 * @param {ConfigLink[]} links Links to verify.
 * @returns {boolean} True if all links are secure, false otherwise.
 */
export const verifyLinksAreSecure = (links) => {
  const { origin } = window.location;

  return links.every(({ href }) => isSecureURL(href, origin));
};

/**
 * Get the links to the config files: the `<link rel="cms-config-url">` elements on the page, or
 * the default file next to the admin page if there is none. During development, the config file
 * is loaded from the local live site instead.
 * @returns {ConfigLink[]} Links.
 */
export const getConfigLinks = () => {
  const links = /** @type {HTMLLinkElement[]} */ ([
    ...document.querySelectorAll('link[rel="cms-config-url"]'),
  ]).map(
    // A link element without the `type` attribute has an empty `type`, which has to fall back to
    // the default type like a missing one
    ({ href, type }) => /** @type {ConfigLink} */ ({ href, type: type || undefined }),
  );

  if (!links.length) {
    links.push(
      DEV_SITE_URL
        ? { href: `${DEV_SITE_URL}${DEV_CONFIG_PATH}` }
        : { href: getConfigPath(window.location.pathname) },
    );
  }

  return links;
};

/**
 * Start requesting the config files, so the response is on its way while the app is being mounted
 * rather than requested afterwards. This is called as soon as the CMS is initialized. The links
 * are resolved again when the config is actually loaded, and a response is only reused if it was
 * requested for the same URL, so a `<link>` that appears later is still honoured. The parser a
 * TOML file needs is loaded ahead of time as well. Any failure is reported then.
 */
export const prefetchCmsConfig = () => {
  const links = getConfigLinks();

  if (!verifyLinksAreSecure(links)) {
    return;
  }

  links.forEach(({ href, type }) => {
    if (type) {
      // Start loading the TOML parser as well, if needed. Any failure is reported by `fetchFile()`
      loadConfigParser(type).catch(() => {});
    }

    try {
      const url = new URL(href, window.location.href);

      if (!prefetchedResponses.has(url.href)) {
        const promise = requestFile(url);

        // Reported by `fetchFile()` when the response is consumed
        promise.catch(() => {});
        prefetchedResponses.set(url.href, promise);
      }
    } catch {
      // An invalid URL is reported by `fetchFile()` as well
    }
  });
};

/**
 * Fetch the YAML/JSON CMS configuration file(s) and return a parsed, merged object.
 * @param {object} [options] Options.
 * @param {boolean} [options.manualInit] Whether a manual config is provided. This can affect error
 * handling.
 * @returns {Promise<object>} Configuration.
 * @throws {Error} When fetching or parsing has failed.
 */
export const fetchCmsConfig = async ({ manualInit = false } = {}) => {
  const links = getConfigLinks();

  if (!verifyLinksAreSecure(links)) {
    throw new Error(_('config.error.insecure_urls', { values: { count: links.length } }));
  }

  const showSchemaTip = env.isLocalHost && !manualInit && links.length === 1;
  /** @type {Record<string, any>[]} */
  let objects;

  try {
    objects = await Promise.all(
      links.map((link) => fetchFile(link, { manualInit, showSchemaTip })),
    );
  } finally {
    // Drop a response requested ahead of time for a file that wasn’t named after all
    prefetchedResponses.clear();
  }

  if (objects.length === 1) {
    return objects[0];
  }

  return mergeAll(...objects);
};
