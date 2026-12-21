/**
 * Name of the cache the service worker keeps the files of the CMS in.
 */
export const CACHE_NAME = 'sveltia-cms-offline';

/**
 * Hosts of the CDNs the CMS loads its scripts, libraries, fonts and locales from.
 */
export const CDN_HOSTS = ['unpkg.com', 'cdn.jsdelivr.net'];

/**
 * Search parameter the CMS appends to the URL of a configuration file, so it isn’t read from the
 * browser’s HTTP cache.
 */
export const TIMESTAMP_PARAM = '_';
