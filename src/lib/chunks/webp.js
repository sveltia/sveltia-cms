/**
 * Entry point of the `webp` chunk, built separately from the main bundle and loaded on demand, as
 * only a browser that can’t encode WebP images by itself, like Safari, needs it. The encoder picks
 * its SIMD or plain build on first use. The WebAssembly files of both are emitted next to the
 * chunk. See `buildChunks()` in `scripts/vite/chunks.js`.
 */
import encodeWebP from '@jsquash/webp/encode.js';

export default encodeWebP;
