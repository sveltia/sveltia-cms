// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getTestConfig } from '$lib/test/content-check';

/**
 * Import the modules anew, as `CMS.init()` can’t be undone.
 * @returns {Promise<any>} Functions and state.
 */
const load = async () => {
  vi.resetModules();

  const { runWithConfig } = await import('./config');
  const { setCmsInitialized } = await import('$lib/services/app/init-state');
  const { cmsConfig } = await import('$lib/services/config');
  const configInit = await import('$lib/services/config/init');

  return { runWithConfig, setCmsInitialized, cmsConfig, configInit };
};

/**
 * Get a configuration with one collection.
 * @param {string} name Field name.
 * @returns {any} Configuration.
 */
const getConfig = (name) => getTestConfig([{ name }]);

describe('runWithConfig()', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'debug').mockImplementation(() => {});
  });

  test('runs calls one at a time, applying each configuration once', async () => {
    const { runWithConfig, cmsConfig, configInit } = await load();
    const apply = vi.spyOn(configInit, 'applyRawConfig');
    const first = getConfig('a');
    const second = getConfig('b');

    /**
     * Read the field name of the applied configuration after a moment.
     * @returns {Promise<string>} Name.
     */
    const task = async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });

      return /** @type {any} */ (cmsConfig.current).collections[0].fields[0].name;
    };

    await expect(
      Promise.all([first, first, second, first].map((config) => runWithConfig(config, task))),
    ).resolves.toEqual(['a', 'a', 'b', 'a']);
    expect(apply).toHaveBeenCalledTimes(3);
  });

  test('rejects an invalid configuration, and tries it again next time', async () => {
    const { runWithConfig } = await load();
    const config = getConfig('a');
    const { media_folder: mediaFolder } = config;
    const task = vi.fn(async () => 'done');

    delete config.media_folder;

    await expect(runWithConfig(config, task)).rejects.toThrow(
      /^The configuration is invalid: .*media/s,
    );
    config.media_folder = mediaFolder;
    await expect(runWithConfig(config, task)).resolves.toBe('done');
    expect(task).toHaveBeenCalledOnce();
  });

  test('passes on an error that isn’t about the configuration', async () => {
    const { runWithConfig } = await load();
    const config = getConfig('a');

    // A function can’t be cloned
    config.fn = vi.fn();

    await expect(runWithConfig(config, vi.fn())).rejects.toThrow('could not be cloned');
  });

  test('requires a configuration before CMS.init()', async () => {
    const { runWithConfig } = await load();

    await expect(runWithConfig(undefined, vi.fn())).rejects.toThrow('is required');
  });

  test('uses the loaded configuration once CMS.init() has been called', async () => {
    const { runWithConfig, setCmsInitialized, configInit } = await load();
    const task = vi.fn(async () => 'done');

    setCmsInitialized();

    await expect(runWithConfig(getConfig('a'), task)).rejects.toThrow('can’t be used');
    await expect(runWithConfig(undefined, task)).rejects.toThrow('hasn’t been loaded');
    await configInit.applyRawConfig(getConfig('a'));
    await expect(runWithConfig(undefined, task)).resolves.toBe('done');
  });

  test('never replaces the configuration if CMS.init() is called meanwhile', async () => {
    const { runWithConfig, setCmsInitialized } = await load();
    const result = runWithConfig(getConfig('a'), vi.fn());

    setCmsInitialized();

    await expect(result).rejects.toThrow('can’t be used');
  });

  test('doesn’t take an earlier configuration for the one of the CMS', async () => {
    const { runWithConfig, setCmsInitialized, configInit } = await load();
    const task = vi.fn(async () => 'done');

    await runWithConfig(getConfig('a'), task);
    setCmsInitialized();

    await expect(runWithConfig(undefined, task)).rejects.toThrow('hasn’t been loaded');
    await configInit.applyRawConfig(getConfig('b'));
    await expect(runWithConfig(undefined, task)).resolves.toBe('done');
  });
});
