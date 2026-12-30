import { createHash } from 'crypto';
import path from 'path';

import { SHARED_MODULES_KEY_PREFIX } from '../../src/lib/chunks/constants.js';

import { assertConstantExports, getImports } from './chunk-modules.js';
import { readPackageJson, resolveModuleDir } from './utils.js';

/**
 * Name of the chunk with the parsers Sveltia UI checks a change made in a rich text editor with.
 */
export const RICH_TEXT_CHECK_CHUNK = 'rich-text-check';

/**
 * Import of the parsers in Sveltia UI. It’s a dynamic one, but the main bundle is an IIFE, which
 * can’t be split, so they would be a part of it.
 */
const PARSERS_IMPORT = "await import('./parsers.js')";
/**
 * Absolute path of the module with the loader of the chunk.
 */
const LOADER_FILE = path.resolve('src/lib/services/app/rich-text-check.js');
/**
 * Prefix of the module IDs the chunk resolves a shared module to.
 */
const SHARED_MODULE_ID_PREFIX = '\0rich-text-check:';

/**
 * @typedef {object} RichTextCheckModules
 * @property {string} checkFile Absolute path of the Sveltia UI module that loads the parsers.
 * @property {string} entryFile Absolute path of the module with the parsers, the chunk’s entry.
 * @property {Set<string>} ownFiles Absolute paths of the Sveltia UI modules bundled into the chunk,
 * the entry included.
 * @property {{ id: string, names: string[] }[]} sharedModules Sveltia UI modules the chunk takes
 * from the main bundle, which has them anyway, and the names of the exports.
 * @property {string} sharedModulesKey Global property the main bundle shares them on. It names the
 * release and the layout, like that of the app chunks; see `getSharedModulesKey()` in `chunks.js`.
 */

/**
 * Tell which modules of Sveltia UI the chunk bundles and which it takes from the main bundle. The
 * modules next to the entry are only there for the check, so the chunk has them, along with the
 * packages they import.
 * @param {string} [uiDir] Directory of the Sveltia UI modules.
 * @returns {RichTextCheckModules} Modules.
 * @throws {Error} If the main bundle can’t share one of the exports.
 */
export const getRichTextCheckModules = (uiDir = resolveModuleDir('@sveltia/ui')) => {
  const dir = path.join(uiDir, 'components/text-editor/conversion/active-content');
  const checkFile = path.join(dir, 'check.js');
  const entryFile = path.join(dir, 'parsers.js');
  const ownFiles = new Set([entryFile]);
  /** @type {Map<string, Set<string>>} */
  const sharedNames = new Map();

  // A `Set` is visited in the order of insertion, including what’s added while it’s visited
  ownFiles.forEach((file) => {
    getImports(file)
      .filter(({ specifier }) => specifier.startsWith('.'))
      .forEach(({ specifier, names }) => {
        const id = path.resolve(path.dirname(file), specifier);

        if (path.dirname(id) === dir && id !== checkFile) {
          ownFiles.add(id);

          return;
        }

        sharedNames.set(id, new Set([...(sharedNames.get(id) ?? []), ...names]));
      });
  });

  const sharedModules = [...sharedNames.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, names]) => ({ id, names: [...names].sort() }));

  sharedModules.forEach(({ id, names }) => {
    assertConstantExports(id, names);
  });

  const layoutId = createHash('sha256')
    .update(JSON.stringify(sharedModules.map(({ id, names }) => [path.relative(uiDir, id), names])))
    .digest('hex')
    .slice(0, 12);

  return {
    checkFile,
    entryFile,
    ownFiles,
    sharedModules,
    sharedModulesKey: `${SHARED_MODULES_KEY_PREFIX}UI_${readPackageJson().version}_${layoutId}`,
  };
};

/**
 * In the CDN builds, make Sveltia UI load the parsers from the chunk, and share the modules the
 * chunk needs on `globalThis`. The development server and the npm build have the parsers imported
 * as they are.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const loadRichTextCheckChunk = () => {
  const { checkFile, ownFiles, sharedModules, sharedModulesKey } = getRichTextCheckModules();

  return {
    name: 'load-rich-text-check-chunk',
    apply: 'build',
    enforce: 'pre',
    // eslint-disable-next-line jsdoc/require-jsdoc
    transform(code, id) {
      if (id !== checkFile) {
        return null;
      }

      if (code.split(PARSERS_IMPORT).length !== 2) {
        return this.error(`Sveltia UI no longer loads the parsers with ${PARSERS_IMPORT}`);
      }

      return {
        // The imports are hoisted, so they can come last, which keeps the lines as they are
        code: [
          code.replace(PARSERS_IMPORT, 'await richTextCheckChunk.load()'),
          "import { richTextCheckChunk } from '$lib/services/app/rich-text-check';",
          ...sharedModules.map(
            ({ id: moduleId, names }, index) =>
              `import { ${names.map((name, i) => `${name} as m${index}_${i}`).join(', ')} } from ${JSON.stringify(moduleId)};`,
          ),
          `globalThis[${JSON.stringify(sharedModulesKey)}] = [${sharedModules
            .map(({ names }, index) => `[${names.map((_name, i) => `m${index}_${i}`).join(', ')}]`)
            .join(', ')}];`,
        ].join('\n'),
        map: null,
      };
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    generateBundle(_options, bundle) {
      const file = Object.values(bundle)
        .flatMap((output) => (output.type === 'chunk' ? output.moduleIds : []))
        .find((id) => ownFiles.has(id));

      if (file) {
        this.error(`The main bundle imports ${file}, which the ${RICH_TEXT_CHECK_CHUNK} chunk has`);
      }
    },
  };
};

/**
 * In the npm build, where Sveltia UI imports the parsers as they are, have the loader of the chunk
 * import them too, so they can be loaded ahead of an editor, for the service worker to keep them.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const importRichTextCheck = () => ({
  name: 'import-rich-text-check',
  enforce: 'pre',
  // eslint-disable-next-line jsdoc/require-jsdoc
  load: (id) =>
    id === LOADER_FILE
      ? [
          "import { createLazyModule } from '$lib/services/api/lazy-module';",
          'export const richTextCheckChunk = createLazyModule({',
          `  loader: () => import(${JSON.stringify(getRichTextCheckModules().entryFile)}),`,
          "  notLoadedMessage: 'The parsers are not loaded yet.',",
          '});',
        ].join('\n')
      : null,
});

/**
 * In a chunk build, resolve the modules the parsers share with the rest of Sveltia UI to the copy
 * in the main bundle; see {@link loadRichTextCheckChunk}.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const shareRichTextCheckModules = () => {
  const { ownFiles, sharedModules, sharedModulesKey } = getRichTextCheckModules();

  return {
    name: 'share-rich-text-check-modules',
    enforce: 'pre',
    // eslint-disable-next-line jsdoc/require-jsdoc
    resolveId(source, importer) {
      if (!importer || !ownFiles.has(importer) || !source.startsWith('.')) {
        return null;
      }

      const id = path.resolve(path.dirname(importer), source);

      return ownFiles.has(id)
        ? id
        : `${SHARED_MODULE_ID_PREFIX}${sharedModules.findIndex((module) => module.id === id)}`;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    load: (id) => {
      if (!id.startsWith(SHARED_MODULE_ID_PREFIX)) {
        return null;
      }

      const index = Number(id.slice(SHARED_MODULE_ID_PREFIX.length));
      const { names } = sharedModules[index];

      return [
        // A chunk cached from another release fails to load, so `loadChunk()` falls back to the
        // copy of this release on the CDN
        `const list = globalThis[${JSON.stringify(sharedModulesKey)}];`,
        "if (!list) throw new Error('The chunk was built with another version of the CMS.');",
        `const [${names.map((_name, i) => `e${i}`).join(', ')}] = list[${index}];`,
        `export { ${names.map((name, i) => `e${i} as ${name}`).join(', ')} };`,
      ].join('\n');
    },
  };
};
