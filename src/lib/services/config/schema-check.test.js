// @vitest-environment happy-dom

import { LocalStorage } from '@sveltia/utils/storage';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { customFieldTypeRegistry } from '$lib/services/api/registries';

import { VALIDATED_CONFIG_STORAGE_KEY, validateSchemaIfChanged } from './schema-check';

const { mockLoad, mockValidate, mockStorage } = vi.hoisted(() => ({
  mockLoad: vi.fn(),
  mockValidate: vi.fn(),
  mockStorage: new Map(),
}));

vi.mock('$lib/services/app/chunks', async (importOriginal) => ({
  ...(await importOriginal()),
  /**
   * Stand-in for the chunk loader.
   * @returns {{ load: any }} Loader.
   */
  createChunkModule: () => ({ load: mockLoad }),
}));
vi.mock('@sveltia/utils/storage', () => ({
  LocalStorage: { get: vi.fn(), set: vi.fn() },
}));

/**
 * Check a configuration.
 * @param {any} [config] Configuration.
 * @param {object} [options] Options.
 * @param {boolean} [options.partial] Whether the configuration is partial.
 * @returns {Promise<void>} Nothing.
 */
const check = (config = { a: 1 }, { partial = false } = {}) =>
  validateSchemaIfChanged({
    config,
    partial,
    collectors: /** @type {any} */ ({ errors: new Set(), warnings: new Set() }),
  });

describe('validateSchemaIfChanged()', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', false);
    mockStorage.clear();
    vi.mocked(LocalStorage.get).mockImplementation(async (key) => mockStorage.get(key));
    vi.mocked(LocalStorage.set).mockImplementation(async (key, value) => {
      mockStorage.set(key, value);
    });
    mockValidate.mockReset().mockReturnValue('checked');
    mockLoad.mockReset().mockResolvedValue({
      validateConfigSchema: mockValidate,
      /**
       * Stand-in for the schemas.
       * @returns {string} Schemas.
       */
      getConfigSchemas: () => 'schemas',
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    customFieldTypeRegistry.clear();
  });

  test('validates a configuration once, then skips it without loading the chunk', async () => {
    await check();

    expect(mockValidate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ config: { a: 1 }, schemas: 'schemas', partial: false }),
    );

    mockLoad.mockClear();
    await check();

    expect(mockLoad).not.toHaveBeenCalled();
    expect(mockValidate).toHaveBeenCalledOnce();
  });

  test('validates again once anything it’s checked with changes', async () => {
    await check();
    await check({ a: 2 });
    await check({ a: 1 }, { partial: true });
    customFieldTypeRegistry.set('rating', {
      /**
       * Stand-in control component.
       * @returns {undefined} Nothing.
       */
      control: () => undefined,
      schema: { properties: {} },
    });
    await check();

    expect(mockValidate).toHaveBeenCalledTimes(4);
  });

  test('keeps the last few configurations only', async () => {
    await check({ a: 0 });
    await check({ a: 0 }, { partial: true });
    // Both are kept, as for a site with a private configuration file
    await check({ a: 0 });
    expect(mockValidate).toHaveBeenCalledTimes(2);

    await [1, 2, 3, 4, 5].reduce(
      (previous, a) => previous.then(() => check({ a })),
      Promise.resolve(),
    );

    expect(mockStorage.get(VALIDATED_CONFIG_STORAGE_KEY)).toHaveLength(5);
    await check({ a: 0 });
    expect(mockValidate).toHaveBeenCalledTimes(8);
  });

  test.each(['errors', 'warnings'])('remembers nothing with %s', async (type) => {
    mockValidate.mockImplementation(({ collectors }) => {
      collectors[type].add('Message');

      return 'checked';
    });

    await check();
    await check();

    expect(mockValidate).toHaveBeenCalledTimes(2);
    expect(LocalStorage.set).not.toHaveBeenCalled();
  });

  test.each(['incomplete', 'failed'])('remembers nothing if the check is %s', async (status) => {
    mockValidate.mockReturnValue(status);

    await check();

    expect(LocalStorage.set).not.toHaveBeenCalled();
  });

  test('carries on without validation if the chunk can’t be loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = new Error('Offline');

    mockLoad.mockRejectedValue(error);

    await expect(check()).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('Skipping configuration schema validation', error);
    expect(mockValidate).not.toHaveBeenCalled();
    expect(LocalStorage.set).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test('carries on without validation if the chunk takes too long to load', async () => {
    vi.useFakeTimers();

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    // A request a firewall leaves hanging
    mockLoad.mockReturnValue(new Promise(() => {}));

    const result = check();

    // The hash of the configuration is made first, which doesn’t depend on the timers
    await vi.waitFor(() => expect(mockLoad).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(5000);
    await expect(result).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith(
      'Skipping configuration schema validation',
      new Error('The configuration schema is taking too long to load.'),
    );
    expect(mockValidate).not.toHaveBeenCalled();
    expect(LocalStorage.set).not.toHaveBeenCalled();
    warn.mockRestore();
    vi.useRealTimers();
  });

  test('always validates in development', async () => {
    vi.stubEnv('DEV', true);

    await check();
    await check();

    expect(mockValidate).toHaveBeenCalledTimes(2);
    expect(LocalStorage.set).not.toHaveBeenCalled();
  });

  test('always validates a configuration that can’t be serialized', async () => {
    const config = /** @type {any} */ ({});

    config.self = config;

    await check(config);
    await check(config);

    expect(mockValidate).toHaveBeenCalledTimes(2);
    expect(LocalStorage.set).not.toHaveBeenCalled();
  });

  test('validates if the storage holds garbage', async () => {
    mockStorage.set(VALIDATED_CONFIG_STORAGE_KEY, { not: 'a list' });

    await check();

    expect(mockValidate).toHaveBeenCalledOnce();
    expect(mockStorage.get(VALIDATED_CONFIG_STORAGE_KEY)).toEqual([expect.any(String)]);
  });

  test('validates if the storage can’t be used', async () => {
    vi.mocked(LocalStorage.get).mockRejectedValue(new Error('Denied'));
    vi.mocked(LocalStorage.set).mockRejectedValue(new Error('Denied'));

    await expect(check()).resolves.toBeUndefined();
    await expect(check()).resolves.toBeUndefined();

    expect(mockValidate).toHaveBeenCalledTimes(2);
  });

  test('validates if a hash can’t be made', async () => {
    const digest = vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('Insecure'));

    await expect(check()).resolves.toBeUndefined();

    expect(mockValidate).toHaveBeenCalledOnce();
    expect(LocalStorage.set).not.toHaveBeenCalled();
    digest.mockRestore();
  });
});
