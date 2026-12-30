import path from 'path';

import { getChunkModules } from './chunk-modules.js';

/**
 * Directory of the chunk entries.
 */
export const CHUNK_ENTRY_DIR = 'src/lib/chunks';

/**
 * Chunks made of app modules rather than a package, which take the modules they share with the rest
 * of the app from the main bundle: the AI services and the AI Assistant panel, which only users
 * with an API key use, the backends a site may not use, the Map field, which few sites have, the
 * live preview, which is an option, the Asset Library and the asset dialogs, the configuration
 * schema and its validator, which are only needed once the configuration changes, the
 * configuration editor, which only developers use, the messages of configuration errors and
 * warnings, which are only needed if there are any, the image editor and the Create Image panels,
 * which are only needed once a user edits or creates an image, the settings and the re-saving of
 * all content, which only those who open the settings need, and Sveltia CMS Additions. A chunk owns
 * the modules it imports that the main bundle doesn’t, see {@link getChunkModules}.
 */
export const APP_CHUNKS = [
  'additions',
  'ai',
  'assets',
  'cloud-storage',
  'config-editor',
  'config-messages',
  'config-schema',
  'fs',
  'gitea',
  'gitlab',
  'image-tools',
  'live-preview',
  'map',
  'revisions',
  'settings',
  'workflow',
];

/**
 * Directories the main bundle must import nothing from, so their chunk stays out of it entirely:
 * every module of Sveltia CMS Additions is reached through `getAdditions()`, which keeps a site
 * without it from paying for it. A stray import would quietly pull the module into the main bundle,
 * so the build fails instead.
 */
const SEALED_DIRS = ['src/lib/components/additions', 'src/lib/services/additions'];

/**
 * Packages bundled into the app chunks that import them, rather than shared by the main bundle,
 * which keeps them out of it: ones only chunk-owned modules use and that hold no state, so a chunk
 * can have its own copy. The build fails if the main bundle imports one of them. Don’t list a
 * package such as `@sveltia/ui`, `svelte` or `yaml`, whose state a second copy wouldn’t share.
 */
export const BUNDLED_PACKAGES = ['@cfworker/json-schema', 'diff', 'virtual:config-schema'];

/**
 * Get the path of a chunk’s entry.
 * @param {string} name Chunk name.
 * @returns {string} Path.
 */
export const getChunkEntry = (name) => `${CHUNK_ENTRY_DIR}/${name}.js`;

/**
 * The modules the app chunks own and those they share with the main bundle, worked out on first
 * use, as it takes reading the whole source.
 * @type {import('./chunk-modules.js').ChunkModules | undefined}
 */
let appChunkModules;

/**
 * Forget the analysis, so the source is read again, e.g. for the next build of `build:watch`. The
 * split of the strings, which is worked out from it, is then made again as well.
 */
export const resetAppChunkModules = () => {
  appChunkModules = undefined;
};

/**
 * Get the modules the app chunks own and those they share with the main bundle.
 * @returns {import('./chunk-modules.js').ChunkModules} Modules.
 * @throws {Error} If the main bundle imports a module of a directory in {@link SEALED_DIRS}.
 */
export const getAppChunkModules = () => {
  if (appChunkModules) {
    return appChunkModules;
  }

  const result = getChunkModules({
    entries: APP_CHUNKS.map(getChunkEntry),
    bundledPackages: BUNDLED_PACKAGES,
  });

  const sealedDirs = SEALED_DIRS.map((dir) => `${path.resolve(dir)}${path.sep}`);

  const leaked = [...result.mainFiles].filter((file) =>
    sealedDirs.some((dir) => file.startsWith(dir)),
  );

  if (leaked.length) {
    throw new Error(
      `The main bundle imports modules of the additions chunk: ${leaked.join(', ')}. Use ` +
        '`getAdditions()` instead.',
    );
  }

  appChunkModules = result;

  return result;
};
