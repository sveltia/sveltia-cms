import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * @typedef {typeof import('$lib/chunks/revisions')} RevisionsChunk
 */

/**
 * Loader of the `revisions` chunk, which holds the Revisions dialog, where an entry’s revisions are
 * compared and restored. It’s fetched when the dialog is first opened from the History panel.
 * @type {LazyModule<RevisionsChunk>}
 */
export const revisionsChunk = createChunkModule('revisions');
