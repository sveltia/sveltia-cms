// cspell:words domutils

/**
 * The npm build of the app, run by the `build-npm` Vite plugin once the CDN builds have been
 * written. Unlike those, it’s code-split into ES modules for the consumer’s bundler to process, and
 * doesn’t load anything from a CDN. See `buildNpm()` for the details.
 */

import { existsSync } from 'fs';
import { copyFile, mkdir, readdir, readFile } from 'fs/promises';
import { findPackageJSON } from 'module';
import path from 'path';

import { build, normalizePath } from 'vite';

import { importRichTextCheck } from './rich-text-check.js';
import { resolveModuleDir } from './utils.js';

/**
 * Shiki packages the npm build leaves to the consumer’s bundler rather than bundling: the grammars
 * and themes, which the Sveltia UI self-hosted loaders import one by one. Bundled, they would add a
 * few hundred chunks to every release of the package; as dependencies, they’re installed once and
 * only emitted with the consumer’s app. They’re pinned to the versions Sveltia UI depends on.
 */
const SHIKI_PACKAGES = ['@shikijs/langs', '@shikijs/themes'];

/**
 * Libraries the npm build leaves to the consumer’s bundler, like {@link SHIKI_PACKAGES}: the ones
 * loaded on demand with `loadModule()` that work as they are with any bundler. They take the
 * version ranges the CMS depends on, so a site that uses one of them too can share a single copy.
 * React DOM is bundled instead, as it has to share the bundled React with custom components. So are
 * the jSquash codecs and the PDF.js worker and WebAssembly decoders, which are loaded with URLs a
 * consumer’s bundler only rewrites for files of the package itself, see `pdf-options.npm.js`. SVGO
 * is bundled as well, so it gets the patched dependencies, see {@link bundleSvgoSource}.
 */
const LIBRARY_PACKAGES = [
  '@sindresorhus/transliterate',
  'exifr',
  'immutable',
  'leaflet',
  'pdfjs-dist',
  'terra-draw',
  'turndown',
];

/**
 * All the packages the npm build leaves to the consumer’s bundler.
 */
const NPM_EXTERNAL_PACKAGES = [...SHIKI_PACKAGES, ...LIBRARY_PACKAGES];

/**
 * Check whether a module is imported from one of the {@link NPM_EXTERNAL_PACKAGES}. An import with
 * a query, like the Leaflet marker icon imported with `?url`, is an asset bundled with the app.
 * @param {string} id Module ID.
 * @returns {boolean} Result.
 */
const isNpmExternal = (id) =>
  !id.includes('?') &&
  NPM_EXTERNAL_PACKAGES.some((name) => id === name || id.startsWith(`${name}/`));

/**
 * Get the dependencies of the npm build: the {@link SHIKI_PACKAGES}, pinned to the versions the
 * installed Sveltia UI depends on, as the grammars and themes must match the Shiki version its
 * prebuilt engine was built with, and the {@link LIBRARY_PACKAGES}, with the ranges of the CMS.
 * @param {Record<string, string>} appDependencies Dependencies of the CMS.
 * @returns {Promise<Record<string, string>>} Versions keyed with the package name.
 * @throws {Error} If Sveltia UI doesn’t pin a Shiki package to an exact version, or the CMS doesn’t
 * depend on a library.
 */
export const getNpmDependencies = async (appDependencies) => {
  const { dependencies: uiDependencies } = JSON.parse(
    await readFile(findPackageJSON('@sveltia/ui', import.meta.url), 'utf-8'),
  );

  return Object.fromEntries([
    ...SHIKI_PACKAGES.map((name) => {
      const version = uiDependencies?.[name];

      if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
        throw new Error(`Sveltia UI doesn’t pin ${name} to an exact version: ${version}`);
      }

      return [name, version];
    }),
    ...LIBRARY_PACKAGES.map((name) => {
      const version = appDependencies[name];

      if (!version) {
        throw new Error(`The CMS doesn’t depend on ${name}.`);
      }

      return [name, version];
    }),
  ]);
};

/**
 * Output directory of the npm build, next to the main bundle.
 */
const NPM_DIR = 'package/npm';

/**
 * In the npm build, make sure no codec assigns to `import.meta.url`, as some did for Node and
 * Cloudflare Workers. The webpack bundler replaces `import.meta.url` with a string literal, which
 * turns the assignment into a syntax error. The jSquash codecs no longer do that, but an update
 * could bring it back.
 * @returns {import('vite').Plugin} Vite plugin.
 */
const checkImportMetaAssignment = () => ({
  name: 'check-import-meta-assignment',
  // eslint-disable-next-line jsdoc/require-jsdoc
  transform: (code, id) => {
    // Fail the build rather than ship a package that webpack can’t minify
    if (/\/codec\/(?:enc|dec)\/[\w-]+\.js$/.test(id) && /import\.meta\.url\s*=(?!=)/.test(code)) {
      throw new Error(`Unexpected assignment to \`import.meta.url\` in ${id}.`);
    }

    return null;
  },
});

/**
 * Copy the license files of the HEIC decoder next to its WebAssembly file, which contains libheif
 * and libde265. Both are under the LGPL, which requires the notices and the license to accompany
 * every redistributed copy. They go in a folder of their own with their names kept, as the notices
 * link to the license texts.
 */
const copyHeicLicenses = async () => {
  const packageDir = resolveModuleDir('@jsquash/heic');
  const licensesDir = path.join(NPM_DIR, 'assets/heic_dec.licenses');

  await mkdir(licensesDir, { recursive: true });
  await Promise.all(
    ['LICENSE', 'codec/LICENSE.codec.md', 'codec/LGPL-3.0.txt', 'codec/GPL-3.0.txt'].map((file) =>
      copyFile(path.join(packageDir, file), path.join(licensesDir, path.basename(file))),
    ),
  );
};

/**
 * In the npm build, bundle SVGO from its source modules rather than from the prebuilt file its
 * `browser` entry point resolves to. SVGO depends on versions of `css-what` and `domutils` with
 * known vulnerabilities, and the prebuilt file has them inlined. The `overrides` in
 * `pnpm-workspace.yaml` replace them with patched versions, but only for the modules resolved in
 * this repository: they don’t apply to the prebuilt file, or to a site that installs SVGO as a
 * dependency of the CMS.
 * @returns {import('vite').Plugin} Vite plugin.
 */
const bundleSvgoSource = () => ({
  name: 'bundle-svgo-source',
  enforce: 'pre',
  // eslint-disable-next-line jsdoc/require-jsdoc
  resolveId: (source) =>
    source === 'svgo/browser' ? path.join(resolveModuleDir('svgo'), 'svgo.js') : null,
});

/**
 * Base URL of the Fontsource files on jsDelivr, from which Sveltia UI loads its fonts by default.
 */
const FONT_CDN_BASE_URL = 'https://cdn.jsdelivr.net/fontsource/';

/**
 * In the npm build, remove the `@font-face` rules for the Fontsource CDN from the `FontLinks`
 * component of Sveltia UI. `setupSelfHostedAssets()` registers the bundled fonts with the same
 * descriptors, which are meant to take precedence, but the browser still fetches the CDN files,
 * e.g. as a fallback while a bundled font is loading, which a strict Content Security Policy
 * reports as a violation. The rest of the component, like the `.material-symbols-outlined` class,
 * is kept.
 * @returns {import('vite').Plugin} Vite plugin.
 */
const stripCdnFontFaces = () => {
  // Real path of the component, which Vite and Node both resolve to, whether Sveltia UI is
  // installed from the registry or linked to a local copy
  const componentPath = normalizePath(
    path.resolve(resolveModuleDir('@sveltia/ui'), 'components/util/font-links.svelte'),
  );

  return {
    name: 'strip-cdn-font-faces',
    // Run on the component source, before the Svelte compiler
    enforce: 'pre',
    // eslint-disable-next-line jsdoc/require-jsdoc
    transform(code, id) {
      if (id !== componentPath) {
        return null;
      }

      const result = code.replace(/@font-face\s*\{[^}]*\}/g, (rule) =>
        rule.includes(FONT_CDN_BASE_URL) ? '' : rule,
      );

      // Fail the build rather than ship a package that loads fonts from the CDN, e.g. once a
      // Sveltia UI update has changed the rules so the replacement above no longer matches
      if (result.includes(FONT_CDN_BASE_URL)) {
        this.error(`Unexpected \`@font-face\` rules for the CDN left in ${id}.`);
      }

      // Also fail once Sveltia UI no longer declares the rules, so this plugin doesn’t linger
      if (result === code) {
        this.error(`No \`@font-face\` rules for the CDN found in ${id}. Remove this plugin.`);
      }

      return { code: result, map: null };
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(
        (chunk) => chunk.type === 'chunk' && chunk.code.includes(FONT_CDN_BASE_URL),
      );

      if (chunks.length) {
        this.error(
          `The CDN fonts are still referenced in: ${chunks.map(({ fileName }) => fileName).join(', ')}`,
        );
      }
    },
  };
};

/**
 * Path of the module holding the loaders of the published locale files, see
 * {@link publishedLocales}. The npm build always puts it in a chunk of its own, so that the locale
 * files are at the same relative path whichever parts of the app import it.
 */
const PUBLISHED_LOCALES_MODULE = path.resolve('src/lib/services/app/published-locales.js');

/**
 * In the npm build, generate `published-locales.js` with a loader for each locale file published
 * with the package, except the default one, which is bundled. Each file is imported with a static
 * path, left to the consumer’s bundler to emit it as a chunk: a path with a variable part wouldn’t
 * do, as Vite doesn’t analyze those in `node_modules`. The path is relative to the chunk the
 * module is in, `npm/chunks/published-locales-*.js`; the build fails if it ends up anywhere else,
 * where the paths would point to the wrong folder.
 * @param {string[]} locales Locale codes of the app.
 * @returns {import('vite').Plugin} Vite plugin.
 */
const publishedLocales = (locales) => {
  const localesDir = '../../locales/';

  return {
    name: 'published-locales',
    // eslint-disable-next-line jsdoc/require-jsdoc
    load: (id) => {
      if (id !== PUBLISHED_LOCALES_MODULE) {
        return null;
      }

      const loaders = locales
        .filter((locale) => locale !== 'en-US')
        .map((locale) => `  '${locale}': () => import('${localesDir}${locale}.json'),`);

      return `export const PUBLISHED_LOCALE_LOADERS = {\n${loaders.join('\n')}\n};\n`;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    resolveId: (source, importer) =>
      importer === PUBLISHED_LOCALES_MODULE && source.startsWith(localesDir)
        ? { id: source, external: true }
        : null,
    // eslint-disable-next-line jsdoc/require-jsdoc
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(
        (chunk) =>
          chunk.type === 'chunk' && chunk.dynamicImports.some((id) => id.startsWith(localesDir)),
      );

      if (chunks.length !== 1 || !/^chunks\/[^/]+$/.test(chunks[0].fileName)) {
        this.error(
          `The locale files must be imported from one file in \`chunks\`, but are imported from: ${
            chunks.map(({ fileName }) => fileName).join(', ') || 'nowhere'
          }`,
        );
      }
    },
  };
};

/**
 * In the npm build, load the `.npm.js` variant of a module wherever there is one, e.g.
 * `heic-worker-factory.npm.js` for `heic-worker-factory.js`. A variant replaces code that uses a
 * CDN, either with code that bundles the same files, or with a stand-in when the feature is left
 * out, like `pdf.npm.js`. That can’t be done with `import.meta.env.NPM_BUILD` alone: a bundler
 * handles the modules and assets a module references before the unused branches are removed.
 * @returns {import('vite').Plugin} Vite plugin.
 */
const useNpmVariants = () => ({
  name: 'use-npm-variants',
  enforce: 'pre',
  // eslint-disable-next-line jsdoc/require-jsdoc
  async resolveId(source, importer, options) {
    if (!importer || source.endsWith('.npm.js')) {
      return null;
    }

    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });

    if (!resolved || resolved.external || !resolved.id.startsWith(path.resolve('src/lib'))) {
      return null;
    }

    const variant = resolved.id.replace(/\.js$/, '.npm.js');

    return variant !== resolved.id && existsSync(variant) ? variant : null;
  },
});

/**
 * Build the npm version of the app once the main bundle has been written. Unlike the CDN builds,
 * it’s code-split, and doesn’t load anything from UNPKG or jsDelivr: it bundles the libraries,
 * fonts and workers as separate chunks and assets the consumer’s bundler picks up, and leaves the
 * locale files published with the package and the Shiki grammars and themes to that bundler, see
 * {@link publishedLocales} and {@link NPM_EXTERNAL_PACKAGES}.
 * @param {object} args Settings shared with the main build.
 * @param {import('vite').UserConfig['resolve']} args.resolve Module resolution options.
 * @param {Record<string, string>} args.define Global constants.
 * @param {() => import('vite').PluginOption[]} args.plugins Function returning the plugins that
 * process the source, like the Svelte compiler. A function, as a plugin instance can only be used
 * in one build.
 * @param {string[]} args.locales Locale codes of the app.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const buildNpm = ({ resolve, define, plugins, locales }) => ({
  name: 'build-npm',
  apply: 'build',
  // eslint-disable-next-line jsdoc/require-jsdoc
  closeBundle: async () => {
    await build({
      configFile: false,
      logLevel: 'warn',
      base: './',
      resolve,
      define: { ...define, 'import.meta.env.NPM_BUILD': 'true' },
      plugins: [
        useNpmVariants(),
        importRichTextCheck(),
        checkImportMetaAssignment(),
        bundleSvgoSource(),
        stripCdnFontFaces(),
        publishedLocales(locales),
        ...plugins(),
      ],
      worker: {
        format: 'es',
        // eslint-disable-next-line jsdoc/require-jsdoc
        plugins: () => [checkImportMetaAssignment()],
      },
      build: {
        outDir: NPM_DIR,
        emptyOutDir: true,
        reportCompressedSize: false,
        chunkSizeWarningLimit: 5000,
        sourcemap: true,
        // Emit every asset as a file, so a strict Content Security Policy needs no `data:` source
        assetsInlineLimit: 0,
        // Leave preloading to the consumer’s bundler: the helper lists our own chunk paths, which
        // no longer exist once the consumer has bundled again the package
        modulePreload: false,
        rolldownOptions: {
          input: { index: 'src/lib/npm.js' },
          external: isNpmExternal,
          output: {
            format: 'es',
            entryFileNames: '[name].js',
            chunkFileNames: 'chunks/[name]-[hash].js',
            assetFileNames: 'assets/[name]-[hash][extname]',
            codeSplitting: {
              groups: [
                {
                  name: 'published-locales',
                  // eslint-disable-next-line jsdoc/require-jsdoc
                  test: (id) => id === PUBLISHED_LOCALES_MODULE,
                },
              ],
            },
            comments: { legal: true },
          },
          preserveEntrySignatures: 'strict',
          checks: { pluginTimings: false },
        },
      },
    });

    // The fonts bundled from Sveltia UI are under the SIL Open Font License, which requires the
    // license to accompany every redistributed copy, but a bundler only emits the files referenced
    // in the code. Copy them next to the font files
    const fontsDir = path.resolve(resolveModuleDir('@sveltia/ui/self-hosted'), 'fonts');

    await Promise.all(
      (await readdir(fontsDir))
        .filter((name) => name.endsWith('.LICENSE.txt'))
        .map((name) => copyFile(path.join(fontsDir, name), path.join(NPM_DIR, 'assets', name))),
    );

    await copyHeicLicenses();
  },
});
