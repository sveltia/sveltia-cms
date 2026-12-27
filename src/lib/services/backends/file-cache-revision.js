import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * Goes up each time the text of the fetched files has been written to the cache. The stores are
 * updated before that, so what reads the text from the cache, like the live preview, reads it again
 * once this changes.
 * @type {{ current: number }}
 */
export const fileCacheRevision = createRawState(0);
