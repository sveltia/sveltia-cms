/**
 * Vitest configuration running `check.test.js` alone, with the app’s aliases and plugins, the
 * English strings loaded and the console output shown. The regular test runs leave the folder out,
 * as the check needs the files `fetch.js` downloads.
 */

import { configDefaults, defineConfig } from 'vitest/config';

import baseConfig from '../../vite.config.js';

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseConfig.test,
    projects: undefined,
    silent: false,
    environment: 'happy-dom',
    include: ['scripts/real-configs/check.test.js'],
    exclude: configDefaults.exclude,
    setupFiles: ['./scripts/real-configs/setup.js'],
  },
});
