/**
 * Version of the live preview protocol.
 */
export const PROTOCOL_VERSION = 1;

/**
 * Prefix of the image URLs a renderer writes for the files in the repository.
 */
export const ASSET_URL_PREFIX = '/@sveltia-cms/asset/';

/**
 * How long to wait after a change before the preview is updated, in milliseconds.
 */
export const UPDATE_DELAY = 150;

/**
 * How long to wait for a renderer worker to get ready, in milliseconds. The code of a large site
 * can take a while to download.
 */
export const WORKER_READY_TIMEOUT = 30000;

/**
 * How long a renderer worker may take to answer before it’s restarted, in milliseconds.
 */
export const WORKER_REQUEST_TIMEOUT = 30000;

/**
 * How long to wait for a page to say it can receive drafts, in milliseconds.
 */
export const PAGE_READY_TIMEOUT = 5000;

/**
 * How often a live page is pinged, in milliseconds.
 */
export const PAGE_PING_INTERVAL = 2000;

/**
 * How many pings in a row a page can leave unanswered before it’s considered gone. Pings are
 * counted rather than time, so a throttled timer or a sleeping computer doesn’t add up, and a page
 * busy with a long task has about 10 seconds.
 */
export const PAGE_MAX_UNANSWERED_PINGS = 4;
