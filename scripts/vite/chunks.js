import { readdirSync } from 'fs';
import path from 'path';

import { svelte } from '@sveltejs/vite-plugin-svelte';
import React from 'react';
import { build } from 'vite';

import { SHARED_MODULES_KEY_PREFIX, SHARED_REACT_KEY } from '../../src/lib/chunks/constants.js';
import svelteConfig from '../../svelte.config.js';

import { getChunkModules, isBundledPackage } from './chunk-modules.js';
import { yamlToJS } from './locales.js';
import { minifyComponentCss } from './minify-css.js';
import { bundleSchema } from './schema.js';
import { readPackageJson, virtualModule } from './utils.js';

/**
 * Directory of the chunk entries.
 */
const CHUNK_ENTRY_DIR = 'src/lib/chunks';

/**
 * Parts of the app that are built as separate ES module chunks, keyed by chunk name: every module
 * in {@link CHUNK_ENTRY_DIR} but the constants, named after the file. A chunk is only loaded when
 * needed, with `loadChunk()`, so the main bundle stays smaller. See the entry files for what each
 * chunk is for.
 * @type {Record<string, string>}
 */
const CHUNKS = Object.fromEntries(
  readdirSync(CHUNK_ENTRY_DIR)
    .filter((fileName) => fileName.endsWith('.js') && fileName !== 'constants.js')
    .map((fileName) => [fileName.replace(/\.js$/, ''), `${CHUNK_ENTRY_DIR}/${fileName}`]),
);

/**
 * Chunks made of app modules rather than a package, which take the modules they share with the rest
 * of the app from the main bundle, keyed by chunk name: the AI services and the AI Assistant panel,
 * which only users with an API key use, the backends a site may not use, the Map field, which few
 * sites have, the live preview, which is an option, the Asset Library and the asset dialogs, the
 * configuration schema and its validator, which are only needed once the configuration changes, the
 * configuration editor, which only developers use, the image editor and the Create Image panels,
 * which are only needed once a user edits or creates an image, the settings and the re-saving of
 * all content, which only those who open the settings need, and Sveltia CMS Additions. The value is
 * the directories whose modules the chunk owns. See {@link getChunkModules}.
 */
const APP_CHUNK_DIRS = {
  additions: ['src/lib/components/additions', 'src/lib/services/additions'],
  ai: [
    'src/lib/components/contents/details/sidebar/assistant',
    'src/lib/services/contents/editor/assistant',
    'src/lib/services/integrations/ai',
    'src/lib/services/integrations/translators',
    'src/lib/services/integrations/web-search',
  ],
  assets: ['src/lib/components/assets', 'src/lib/services/assets'],
  'cloud-storage': ['src/lib/services/integrations/media-libraries/cloud'],
  'config-schema': ['src/lib/services/config/schema'],
  'config-editor': ['src/lib/components/admin/config-editor', 'src/lib/services/config/editor'],
  fs: ['src/lib/services/backends/fs'],
  gitea: ['src/lib/services/backends/git/gitea'],
  gitlab: ['src/lib/services/backends/git/gitlab'],
  'live-preview': [
    'src/lib/components/contents/details/preview/live',
    'src/lib/services/contents/editor/live-preview',
  ],
  'image-tools': [
    'src/lib/components/assets/shared/image-creation',
    'src/lib/components/assets/shared/image-editor',
    'src/lib/services/assets/image-creation',
    'src/lib/services/assets/image-editor',
  ],
  map: ['src/lib/services/contents/fields/map'],
  revisions: [
    'src/lib/components/contents/details/revisions',
    'src/lib/services/contents/entry/revisions',
  ],
  settings: ['src/lib/components/settings', 'src/lib/services/contents/resave'],
  workflow: [
    'src/lib/components/workflow',
    'src/lib/services/backends/git/github',
    'src/lib/services/backends/git/shared',
    'src/lib/services/workflow',
  ],
};

/**
 * Directories the main bundle must import nothing from, so their chunk stays out of it entirely. A
 * backend chunk shares a few constants with the configuration parser, but every module of Sveltia
 * CMS Additions is reached through `getAdditions()`, which keeps a site without it from paying
 * for it. A stray import would quietly pull the module into the main bundle, so the build fails
 * instead.
 */
const SEALED_CHUNK_DIRS = APP_CHUNK_DIRS.additions;
/**
 * Packages bundled into the app chunks that import them, rather than shared by the main bundle,
 * which keeps them out of it: ones only chunk-owned modules use and that hold no state, so a chunk
 * can have its own copy. The build fails if the main bundle imports one of them. Don’t list a
 * package such as `@sveltia/ui`, `svelte` or `yaml`, whose state a second copy wouldn’t share.
 */
const BUNDLED_PACKAGES = ['@cfworker/json-schema', 'diff', 'virtual:config-schema'];
/**
 * The modules the app chunks own and those they share with the main bundle, worked out on first
 * use, as it takes reading the whole source.
 * @type {import('./chunk-modules.js').ChunkModules | undefined}
 */
let appChunkModules;

/**
 * Get the modules the app chunks own and those they share with the main bundle.
 * @returns {import('./chunk-modules.js').ChunkModules} Modules.
 * @throws {Error} If the main bundle imports a module of a chunk in {@link SEALED_CHUNK_DIRS}.
 */
const getAppChunkModules = () => {
  appChunkModules ??= getChunkModules({
    entries: Object.keys(APP_CHUNK_DIRS).map((name) => CHUNKS[name]),
    ownDirs: Object.values(APP_CHUNK_DIRS).flat(),
    bundledPackages: BUNDLED_PACKAGES,
  });

  const sealedDirs = SEALED_CHUNK_DIRS.map((dir) => `${path.resolve(dir)}${path.sep}`);

  const leaked = [...appChunkModules.mainFiles].filter((file) =>
    sealedDirs.some((dir) => file.startsWith(dir)),
  );

  if (leaked.length) {
    throw new Error(
      `The main bundle imports modules of the additions chunk: ${leaked.join(', ')}. Use ` +
        '`getAdditions()` instead.',
    );
  }

  return appChunkModules;
};

/**
 * Get the global property the main bundle shares the modules of the app chunks on. It names the
 * release as well as the layout of the modules, as a chunk is loaded from a fixed URL next to the
 * main bundle: a browser may still have one cached from an earlier release, which would otherwise
 * run its outdated code against the new main bundle whenever the layout hasn’t changed.
 * @returns {string} Property name.
 */
const getSharedModulesKey = () => {
  const { version } = readPackageJson();

  return `${SHARED_MODULES_KEY_PREFIX}${version}_${getAppChunkModules().layoutId}`;
};

/**
 * Prefix of the module IDs the app chunks resolve a shared module to.
 */
const SHARED_MODULE_ID_PREFIX = '\0shared-module:';
/**
 * ID of the module the shared modules of an app chunk take the array of shared modules from.
 */
const SHARED_MODULE_LIST_ID = '\0shared-module-list';

/**
 * Collect the modules the app chunks import from the main bundle, so `main.js` can share them on
 * `globalThis`. Each module is an array of the exports the chunks use, in the order
 * {@link getChunkModules} gives, so the chunks take them by position rather than by name, which the
 * minifier would have mangled anyway. The chunks are only built for the CDN bundles: the npm build,
 * the development server and the tests import their entries like any other module, so the array is
 * empty there.
 * @param {object} [options] Options.
 * @param {boolean} [options.enabled] Whether the build is a CDN one.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const collectSharedModules = ({ enabled = false } = {}) => {
  let isBuild = false;

  return virtualModule({
    name: 'collect-shared-modules',
    id: 'virtual:shared-modules',
    hooks: {
      // eslint-disable-next-line jsdoc/require-jsdoc
      configResolved: (config) => {
        isBuild = config.command === 'build';
      },
      // eslint-disable-next-line jsdoc/require-jsdoc
      buildStart: () => {
        // Read the source again for each CDN build, which `build:watch` runs on every change
        if (enabled) {
          appChunkModules = undefined;
        }
      },
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    load: () => {
      if (!enabled || !isBuild) {
        return "export const sharedModulesKey = '';\nexport default [];";
      }

      const { sharedModules } = getAppChunkModules();

      return [
        `export const sharedModulesKey = ${JSON.stringify(getSharedModulesKey())};`,
        ...sharedModules.map(({ id: moduleId, names }, index) =>
          names.length
            ? `import { ${names.map((name, i) => `${name} as m${index}_${i}`).join(', ')} } from ${JSON.stringify(moduleId)};`
            : '',
        ),
        `export default [${sharedModules
          .map(({ names }, index) => `[${names.map((_name, i) => `m${index}_${i}`).join(', ')}]`)
          .join(', ')}];`,
      ].join('\n');
    },
  });
};

/**
 * Whether the given module specifier points to a package.
 * @param {string} specifier Module specifier.
 * @returns {boolean} Result.
 */
const isPackageSpecifier = (specifier) => !/^(?:\.|\/|\$lib\/|\0)/.test(specifier);

/**
 * In a chunk build, resolve every module an app chunk imports from the main bundle to the copy the
 * main bundle shares on `globalThis` (see {@link collectSharedModules}), rather than bundling a
 * second one, which wouldn’t share the state of the app’s modules. Only the modules the chunk owns
 * and the {@link BUNDLED_PACKAGES} are bundled; importing anything else fails the build, as it
 * would be a module the analysis has missed.
 * @returns {import('vite').Plugin} Vite plugin.
 */
const shareMainModules = () => {
  const { ownFiles, sharedModules } = getAppChunkModules();
  const sharedModulesKey = getSharedModulesKey();
  const indexById = new Map(sharedModules.map(({ id }, index) => [id, index]));

  return {
    name: 'share-main-modules',
    enforce: 'pre',
    // eslint-disable-next-line jsdoc/require-jsdoc
    async resolveId(source, importer, options) {
      if (source === SHARED_MODULE_LIST_ID) {
        return source;
      }

      // Vite’s own resolver takes care of a package the chunk bundles itself
      if (!importer || !ownFiles.has(importer) || isBundledPackage(source, BUNDLED_PACKAGES)) {
        return null;
      }

      const id = isPackageSpecifier(source)
        ? source
        : (await this.resolve(source, importer, { ...options, skipSelf: true }))?.id;

      const index = id === undefined ? undefined : indexById.get(id);

      if (index !== undefined) {
        return `${SHARED_MODULE_ID_PREFIX}${index}`;
      }

      if (id !== undefined && ownFiles.has(id)) {
        return id;
      }

      return this.error(`${source}, imported by ${importer}, is not shared by the main bundle`);
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    load: (id) => {
      if (id === SHARED_MODULE_LIST_ID) {
        // A chunk cached from another release finds nothing under the property, and fails to load,
        // so `loadChunk()` falls back to the copy of this release on the CDN
        return [
          `const list = globalThis[${JSON.stringify(sharedModulesKey)}];`,
          "if (!list) throw new Error('The chunk was built with another version of the CMS.');",
          'export default list;',
        ].join('\n');
      }

      if (!id.startsWith(SHARED_MODULE_ID_PREFIX)) {
        return null;
      }

      const index = Number(id.slice(SHARED_MODULE_ID_PREFIX.length));
      const { names } = sharedModules[index];

      if (!names.length) {
        return 'export {};';
      }

      return [
        `import list from ${JSON.stringify(SHARED_MODULE_LIST_ID)};`,
        `const m = list[${index}];`,
        `const ${names.map((_name, i) => `e${i} = m[${i}]`).join(', ')};`,
        `export { ${names.map((name, i) => `e${i} as ${name}`).join(', ')} };`,
      ].join('\n');
    },
  };
};

/**
 * Output directory of the chunks, next to the main bundle.
 */
const CHUNKS_DIR = 'package/dist/chunks';

/**
 * In a chunk build, resolve the `react` package to the React instance the main bundle shares on
 * `globalThis`, rather than bundling a second copy: React elements created by one copy can’t be
 * rendered by another. Every export of the package is re-exported from the shim, so the chunk’s
 * dependencies can import whichever they use.
 * @returns {import('vite').Plugin} Vite plugin.
 */
const shimReact = () =>
  virtualModule({
    name: 'shim-react',
    id: 'react',
    // Run before Vite’s own resolver, which would otherwise resolve the package to its files
    hooks: { enforce: 'pre' },
    // eslint-disable-next-line jsdoc/require-jsdoc
    load: () =>
      [
        `const React = globalThis[${JSON.stringify(SHARED_REACT_KEY)}];`,
        'export default React;',
        ...Object.keys(React).map((key) => `export const ${key} = React[${JSON.stringify(key)}];`),
      ].join('\n'),
  });

/**
 * Build the chunks once the main bundle has been written. They’re built separately because the
 * main bundle is an IIFE, which can’t be split. A package chunk shares nothing with it but React,
 * and an app chunk the modules it imports from the rest of the app.
 * @param {object} args Arguments.
 * @param {import('vite').UserConfig['resolve']} args.resolve Module resolution options.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const buildChunks = ({ resolve }) => ({
  name: 'build-chunks',
  apply: 'build',
  // eslint-disable-next-line jsdoc/require-jsdoc
  closeBundle: async () => {
    await build({
      configFile: false,
      logLevel: 'warn',
      // Load the files a chunk refers to, like the WebAssembly of the WebP encoder, from next to it
      // rather than from the root of whatever site serves it
      base: './',
      define: {
        // `react-dom` picks its production build by this
        'process.env.NODE_ENV': JSON.stringify('production'),
      },
      resolve,
      // The app chunks are made of Svelte components and modules as well as locale strings
      plugins: [
        shimReact(),
        shareMainModules(),
        yamlToJS(),
        // Reads the schema the main build has already generated
        bundleSchema(),
        svelte({ ...svelteConfig, emitCss: false }),
        minifyComponentCss(),
      ],
      build: {
        outDir: CHUNKS_DIR,
        emptyOutDir: true,
        reportCompressedSize: false,
        sourcemap: true,
        rolldownOptions: {
          input: CHUNKS,
          output: {
            format: 'es',
            entryFileNames: '[name].js',
            codeSplitting: {
              groups: [
                {
                  // The modules taken from the main bundle are only a line or two each, so keep
                  // them together: one used by several chunks would otherwise be a file of its own,
                  // and opening a chunk would take dozens of requests
                  name: 'shared-modules',
                  // eslint-disable-next-line jsdoc/require-jsdoc
                  test: (id) =>
                    id === SHARED_MODULE_LIST_ID || id.startsWith(SHARED_MODULE_ID_PREFIX),
                },
              ],
            },
            comments: {
              legal: true,
            },
          },
          preserveEntrySignatures: 'strict',
        },
      },
    });
  },
});
