/**
 * Entry of the service worker, built as `dist/sveltia-cms-sw.js`. A browser only accepts a service
 * worker from the site’s own origin, so a site loads this one from a script of its own:
 *
 * ```js
 * importScripts('https://unpkg.com/@sveltia/cms/dist/sveltia-cms-sw.js');
 * ```
 */

import { startWorker } from '$lib/services/app/service-worker/worker';

startWorker(globalThis);
