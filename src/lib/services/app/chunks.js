import { createLazyModule } from '$lib/services/api/lazy-module';
import { loadChunk } from '$lib/services/app/dependencies';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * Create a loader for a chunk of the CMS bundle, which fetches it with `loadChunk()` the first
 * time it’s needed.
 * @template [T=any]
 * @param {string} name Chunk name, e.g. `map`.
 * @param {object} [options] Options.
 * @param {string} [options.notLoadedMessage] Error message `get` throws before the chunk is
 * loaded. Defaults to one naming the chunk.
 * @returns {LazyModule<T>} Loader.
 */
export const createChunkModule = (
  name,
  { notLoadedMessage = `The ${name} chunk is not loaded yet.` } = {},
) =>
  createLazyModule({
    /**
     * Fetch the chunk.
     * @returns {Promise<T>} Chunk.
     */
    loader: () => loadChunk(name),
    notLoadedMessage,
  });
