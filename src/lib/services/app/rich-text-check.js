import { createChunkModule } from '$lib/services/app/chunks';

/**
 * Loader of the `rich-text-check` chunk: the Markdown parsers Sveltia UI checks a change made in a
 * rich text editor with. In the CDN builds, the editor is made to load them with this rather than
 * an import of its own, see `scripts/vite/rich-text-check.js`. The npm build has no such chunk, and
 * replaces this module with one importing the parsers. The service worker loads them ahead with it.
 */
export const richTextCheckChunk = createChunkModule('rich-text-check');
