import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * @typedef {typeof import('$lib/chunks/live-preview')} LivePreviewChunk
 */

/**
 * Loader of the `live-preview` chunk, which most sites don’t need. It’s fetched when the preview
 * pane is opened for an entry with the `editor.live_preview` option.
 * @type {LazyModule<LivePreviewChunk>}
 */
export const livePreviewChunk = createChunkModule('live-preview');
