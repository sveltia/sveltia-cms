import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * @typedef {typeof import('$lib/chunks/config-editor')} ConfigEditorChunk
 */

/**
 * Loader of the `config-editor` chunk, which holds the configuration editor. It’s fetched when the
 * CMS Configuration section of the Administration page is first opened.
 * @type {LazyModule<ConfigEditorChunk>}
 */
export const configEditorChunk = createChunkModule('config-editor');
