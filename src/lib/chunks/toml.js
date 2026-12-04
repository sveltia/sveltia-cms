/**
 * Entry point of the `toml` chunk, built separately from the main bundle and loaded on demand, as
 * only a site storing its configuration or some of its files in TOML needs it. The library is
 * loaded before such a file is parsed or saved, see `loadTomlLibraryFor()`, so the code using it
 * can stay synchronous. See `buildChunks()` in `scripts/vite/chunks.js`.
 */
export { parse, stringify, TomlDate } from 'smol-toml';
