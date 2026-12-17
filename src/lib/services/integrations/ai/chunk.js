import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * @typedef {typeof import('$lib/chunks/ai')} AiServices
 */

/**
 * Loader of the `ai` chunk, which holds the requests the translation services make, to Google
 * Cloud Translation and the AI services, and those describing or generating an image. They need an
 * API key, so few users ever make one, and the chunk is only fetched for the first request.
 * @type {LazyModule<AiServices>}
 */
export const aiServices = createChunkModule('ai');
