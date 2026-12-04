import { createChunkModule } from '$lib/services/app/chunks';
import { TOML_FORMATS } from '$lib/services/contents/file/constants';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 * @import { FileFormat } from '$lib/types/public';
 */

/**
 * @typedef {typeof import('$lib/chunks/toml')} TomlLibrary
 */

/**
 * Loader of the TOML library, which is kept in the `toml` chunk, as few sites use the format. It’s
 * loaded before a TOML file is parsed or saved, with {@link loadTomlLibraryFor}, so the parsers,
 * the formatters and the serializer can take it synchronously with `tomlLibrary.get()`.
 * @type {LazyModule<TomlLibrary>}
 */
export const tomlLibrary = createChunkModule('toml');

/**
 * Load the TOML library if a file in the given format needs it.
 * @param {FileFormat | string | undefined} format File format, e.g. `toml-frontmatter`.
 * @throws {Error} If the chunk can’t be loaded.
 */
export const loadTomlLibraryFor = async (format) => {
  if (TOML_FORMATS.includes(/** @type {any} */ (format))) {
    await tomlLibrary.load();
  }
};
