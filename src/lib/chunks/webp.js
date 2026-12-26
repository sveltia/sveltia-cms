/**
 * Entry point of the `webp` chunk, built separately from the main bundle and loaded on demand, as
 * only a browser that can’t encode WebP images by itself, like Safari, needs it. The encoder is
 * bundled with the version of `wasm-feature-detect` in the lockfile, rather than loaded from a CDN,
 * which would resolve that dependency to whatever release matches its range at the time. The
 * WebAssembly files are emitted next to the chunk. See `buildChunks()` in `scripts/vite/chunks.js`.
 */
import encodeWebP from '@jsquash/webp/encode.js';

export default encodeWebP;
