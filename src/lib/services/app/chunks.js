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

/**
 * How long to wait for a chunk by default, in milliseconds. A request can be left hanging rather
 * than fail, e.g. by a firewall, and the CMS doesn’t start until the configuration has been
 * checked, which may take a chunk.
 */
const DEFAULT_LOAD_TIMEOUT = 5000;

/**
 * Load a chunk, giving up after the given time.
 * @template T
 * @param {LazyModule<T>} chunkModule Loader made with {@link createChunkModule}.
 * @param {object} options Options.
 * @param {number} [options.timeout] How long to wait, in milliseconds. Default: 5000.
 * @param {string} options.timeoutMessage Error message if the time runs out.
 * @returns {Promise<T>} Chunk.
 * @throws {Error} If the chunk can’t be loaded in time.
 */
export const loadChunkWithin = async (
  chunkModule,
  { timeout = DEFAULT_LOAD_TIMEOUT, timeoutMessage },
) => {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  try {
    return await Promise.race([
      chunkModule.load(),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(timeoutMessage));
        }, timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};
