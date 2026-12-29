import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * @typedef {typeof import('$lib/chunks/assets')} AssetsChunk
 */

/**
 * Loader of the `assets` chunk, which holds the Asset Library and the asset dialogs. It’s fetched
 * when one of them is first shown, or in advance when a field that can open the Select Assets
 * dialog appears.
 * @type {LazyModule<AssetsChunk>}
 */
export const assetsChunk = createChunkModule('assets');
