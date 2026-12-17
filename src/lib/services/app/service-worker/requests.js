import { CDN_HOSTS, TIMESTAMP_PARAM } from '$lib/services/app/service-worker/constants';

/**
 * Types of the requests for the parts of an app, as opposed to its content. An image isn’t one: the
 * images the CMS shows are mostly the site’s own, which would fill up the storage.
 */
const APP_DESTINATIONS = ['font', 'script', 'style', 'worker'];
/**
 * Regular expression matching an exact version in a CDN URL, whose files never change.
 */
const EXACT_VERSION_REGEX = /@\d+\.\d+\.\d+(?:-[\w.-]+)?\//;
/**
 * Regular expression matching the version of the CMS in a CDN URL.
 */
const CMS_VERSION_REGEX = /\/@sveltia\/cms@(?<version>[^/]+)\//;
/**
 * Check if the CMS has appended a timestamp to a URL, which it only does to the URL of a
 * configuration file.
 * @param {URL} url URL.
 * @returns {boolean} Result.
 */
const hasTimestamp = ({ searchParams }) => /^\d{13}$/.test(searchParams.get(TIMESTAMP_PARAM) ?? '');

/**
 * Get the URL a response is cached under: the hash is left out, and so is the timestamp the CMS
 * appends to the URL of a configuration file, which is different each time. There’s only one page,
 * so its query string is left out altogether: it can hold a one-time code after a sign-in, which
 * mustn’t be kept.
 * @param {Pick<Request, 'url' | 'mode'>} request Request.
 * @returns {string} URL.
 */
export const getCacheKey = ({ url, mode }) => {
  const key = new URL(url);

  key.hash = '';

  if (mode === 'navigate') {
    key.search = '';
  } else if (hasTimestamp(key)) {
    key.searchParams.delete(TIMESTAMP_PARAM);
  }

  return key.href;
};

/**
 * Check if a URL is one of a file on a CDN the CMS uses. The `package.json` file, which the CMS
 * reads to find out about a new version, is of no use offline.
 * @param {URL} url URL.
 * @returns {boolean} Result.
 */
export const isCdnFile = ({ protocol, host, pathname }) =>
  protocol === 'https:' && CDN_HOSTS.includes(host) && !pathname.endsWith('/package.json');

/**
 * Check if the response of a request is to be kept for when the user is offline: the admin page,
 * the configuration files, and the scripts, styles and fonts. Anything else is left to the browser,
 * in particular a request sent with credentials, e.g. to the API of the Git service, which must
 * never end up in the cache.
 * @param {Pick<Request, 'url' | 'method' | 'mode' | 'destination' | 'headers'>} request Request.
 * @param {string} scope URL the service worker controls the pages under.
 * @returns {boolean} Result.
 */
export const isCacheableRequest = ({ url, method, mode, destination, headers }, scope) => {
  if (method !== 'GET' || headers.has('Authorization') || headers.has('Range')) {
    return false;
  }

  const parsedURL = new URL(url);

  if (!/^https?:$/.test(parsedURL.protocol)) {
    return false;
  }

  if (mode === 'navigate') {
    return url.startsWith(scope);
  }

  return (
    APP_DESTINATIONS.includes(destination) ||
    isCdnFile(parsedURL) ||
    // Only a configuration file is requested with a timestamp
    hasTimestamp(parsedURL)
  );
};

/**
 * Check if the file at a URL never changes, so the cached one can be used without asking for it
 * again: a file on a CDN with the exact version in its URL.
 * @param {string} url URL.
 * @returns {boolean} Result.
 */
export const isImmutable = (url) => {
  const parsedURL = new URL(url);

  return isCdnFile(parsedURL) && EXACT_VERSION_REGEX.test(decodeURIComponent(parsedURL.pathname));
};

/**
 * Check if a URL is one of a file of another release of the CMS than the one running, which is of
 * no use any more.
 * @param {string} url URL.
 * @param {string} version Version of the CMS running.
 * @returns {boolean} Result.
 */
export const isOutdated = (url, version) => {
  const { version: urlVersion } = new URL(url).pathname.match(CMS_VERSION_REGEX)?.groups ?? {};

  return !!urlVersion && /^\d+\.\d+\.\d+/.test(urlVersion) && urlVersion !== version;
};
