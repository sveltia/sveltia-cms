import { build } from 'vite';

/**
 * Build the service worker once the main bundle has been written. It’s a classic script of its own
 * that a site loads with `importScripts()`, see `src/lib/service-worker.js`.
 * @param {object} args Arguments.
 * @param {import('vite').UserConfig['resolve']} args.resolve Module resolution options.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const buildServiceWorker = ({ resolve }) => ({
  name: 'build-service-worker',
  apply: 'build',
  // eslint-disable-next-line jsdoc/require-jsdoc
  closeBundle: async () => {
    await build({
      configFile: false,
      logLevel: 'warn',
      resolve,
      build: {
        outDir: 'package/dist',
        // The main bundle is there already
        emptyOutDir: false,
        reportCompressedSize: false,
        rolldownOptions: {
          input: 'src/lib/service-worker.js',
          output: { format: 'iife', entryFileNames: 'sveltia-cms-sw.js' },
        },
      },
    });
  },
});
