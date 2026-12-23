import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * @typedef {typeof import('$lib/chunks/image-tools')} ImageToolsChunk
 */

/**
 * Loader of the `image-tools` chunk, which holds the image editor and the panels to create an
 * image. It’s fetched when one of them is first shown.
 * @type {LazyModule<ImageToolsChunk>}
 */
export const imageToolsChunk = createChunkModule('image-tools');
