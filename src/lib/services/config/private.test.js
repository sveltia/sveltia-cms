import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfigErrors } from '$lib/services/config';
import { applyRawConfig, getConfigErrors, getPublicRawConfig } from '$lib/services/config/init';
import { loadPrivateConfig, resetPrivateConfig } from '$lib/services/config/private';
import { tomlLibrary } from '$lib/services/contents/file/toml';

/**
 * @import { BackendService } from '$lib/types/private';
 */

vi.mock('$lib/services/config/init', () => ({
  applyRawConfig: vi.fn(),
  getConfigErrors: vi.fn(),
  getPublicRawConfig: vi.fn(),
}));

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ locale: 'en' }),
);

const PUBLIC_CONFIG = {
  backend: { name: 'github', repo: 'owner/repo', private_config: '.sveltia/config.yml' },
  app_title: 'Acme',
  collections: [{ name: 'public' }],
};

/**
 * Create a backend whose `fetchFileText` returns the given text.
 * @param {string | undefined | Error} result Text, or an error to throw.
 * @returns {BackendService} Backend.
 */
const createBackend = (result) =>
  /** @type {any} */ ({
    fetchFileText: vi.fn(() =>
      result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
    ),
  });

describe('config/private', () => {
  beforeEach(() => {
    vi.mocked(getPublicRawConfig).mockReturnValue(PUBLIC_CONFIG);
    vi.mocked(getConfigErrors).mockImplementation((ex) => [ex.message]);
    vi.mocked(applyRawConfig).mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await resetPrivateConfig();
    vi.mocked(applyRawConfig).mockReset();
    cmsConfigErrors.current = [];
  });

  describe('loadPrivateConfig', () => {
    test('does nothing without a private config file', async () => {
      const backend = createBackend('');

      vi.mocked(getPublicRawConfig).mockReturnValue({ backend: { name: 'github' } });

      await expect(loadPrivateConfig(backend)).resolves.toBe(true);
      expect(backend.fetchFileText).not.toHaveBeenCalled();
      expect(applyRawConfig).not.toHaveBeenCalled();
    });

    test('does nothing before the public config has loaded', async () => {
      vi.mocked(getPublicRawConfig).mockReturnValue(undefined);

      await expect(loadPrivateConfig(createBackend(''))).resolves.toBe(true);
      expect(applyRawConfig).not.toHaveBeenCalled();
    });

    test('merges the file into the public config, appending its collections', async () => {
      const backend = createBackend('app_title: Private\ncollections:\n  - name: private\n');

      await expect(loadPrivateConfig(backend)).resolves.toBe(true);
      expect(backend.fetchFileText).toHaveBeenCalledWith('.sveltia/config.yml');
      expect(applyRawConfig).toHaveBeenCalledExactlyOnceWith({
        ...PUBLIC_CONFIG,
        app_title: 'Private',
        collections: [{ name: 'public' }, { name: 'private' }],
      });
      expect(cmsConfigErrors.current).toEqual([]);
    });

    test('reads a file in another format', async () => {
      vi.mocked(getPublicRawConfig).mockReturnValue({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms.json' },
      });

      await loadPrivateConfig(createBackend('{ "media_folder": "static" }'));

      expect(applyRawConfig).toHaveBeenCalledExactlyOnceWith({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms.json' },
        media_folder: 'static',
      });
    });

    test('loads the TOML parser before reading a TOML file', async () => {
      vi.mocked(getPublicRawConfig).mockReturnValue({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms.toml' },
      });

      await expect(loadPrivateConfig(createBackend('media_folder = "static"'))).resolves.toBe(true);
      expect(applyRawConfig).toHaveBeenCalledExactlyOnceWith({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms.toml' },
        media_folder: 'static',
      });
    });

    test('lets the caller handle a TOML parser that fails to load', async () => {
      const error = new Error('Failed to load the toml chunk.');

      vi.mocked(getPublicRawConfig).mockReturnValue({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms.toml' },
      });
      vi.spyOn(tomlLibrary, 'load').mockRejectedValueOnce(error);

      await expect(loadPrivateConfig(createBackend('media_folder = "static"'))).rejects.toBe(error);
      expect(applyRawConfig).not.toHaveBeenCalled();
    });

    test('starts loading the TOML parser along with the file', async () => {
      const { promise: textLoading, resolve: resolveText } = Promise.withResolvers();
      const loadSpy = vi.spyOn(tomlLibrary, 'load');

      vi.mocked(getPublicRawConfig).mockReturnValue({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms.toml' },
      });

      const backend = /** @type {any} */ ({ fetchFileText: vi.fn(() => textLoading) });
      const promise = loadPrivateConfig(backend);

      expect(loadSpy).toHaveBeenCalledOnce();
      resolveText('media_folder = "static"');
      await expect(promise).resolves.toBe(true);
      loadSpy.mockRestore();
    });

    test('reports a missing TOML file rather than a parser that fails to load', async () => {
      const unhandled = vi.fn();

      process.on('unhandledRejection', unhandled);
      vi.mocked(getPublicRawConfig).mockReturnValue({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms.toml' },
      });
      vi.spyOn(tomlLibrary, 'load').mockRejectedValueOnce(new Error('toml'));

      await expect(loadPrivateConfig(createBackend(undefined))).rejects.toThrow(
        'config.error.private_config_not_found',
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
      process.off('unhandledRejection', unhandled);
      expect(unhandled).not.toHaveBeenCalled();
    });

    test('discards a TOML file once the user has signed out while the parser loads', async () => {
      vi.mocked(getPublicRawConfig).mockReturnValue({
        backend: { name: 'github', repo: 'owner/repo', private_config: 'cms.toml' },
      });

      const isStale = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);

      await expect(
        loadPrivateConfig(createBackend('media_folder = "static"'), { isStale }),
      ).resolves.toBe(false);
      expect(applyRawConfig).not.toHaveBeenCalled();
    });

    test('ignores the options needed before the file is read', async () => {
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await loadPrivateConfig(
        createBackend('backend:\n  name: gitlab\nload_config_file: false\nmedia_folder: static\n'),
      );

      expect(applyRawConfig).toHaveBeenCalledExactlyOnceWith({
        ...PUBLIC_CONFIG,
        media_folder: 'static',
      });
      expect(consoleWarnSpy).toHaveBeenCalledTimes(2);
      expect(consoleWarnSpy.mock.calls[0][0]).toContain('`backend` option');
      consoleWarnSpy.mockRestore();
    });

    test('lets the caller report a missing file like the other files', async () => {
      const backend = /** @type {BackendService} */ ({});

      await expect(loadPrivateConfig(backend)).rejects.toThrow(
        expect.objectContaining({
          message: 'config.error.private_config_not_found',
          cause: { message: 'config.error.private_config_not_found' },
        }),
      );
      expect(cmsConfigErrors.current).toEqual([]);
      expect(applyRawConfig).not.toHaveBeenCalled();
    });

    test('reports a file with a syntax error, and applies the public config again', async () => {
      await expect(loadPrivateConfig(createBackend('a: [b'))).resolves.toBe(false);
      expect(cmsConfigErrors.current).toEqual(['config.error.private_config_parse_failed']);
      expect(applyRawConfig).toHaveBeenCalledExactlyOnceWith(PUBLIC_CONFIG, { partial: true });
    });

    test('reports a file that doesn’t hold an object', async () => {
      await expect(loadPrivateConfig(createBackend('- a list'))).resolves.toBe(false);
      expect(cmsConfigErrors.current).toEqual(['config.error.private_config_parse_failed']);
    });

    test('reports the errors found in the merged config', async () => {
      vi.mocked(applyRawConfig)
        .mockRejectedValueOnce(new Error('Errors found in configuration'))
        .mockResolvedValueOnce(undefined);
      vi.mocked(getConfigErrors).mockReturnValue(['Collections are not defined.']);

      await expect(loadPrivateConfig(createBackend('app_title: Private'))).resolves.toBe(false);
      expect(cmsConfigErrors.current).toEqual(['Collections are not defined.']);
      expect(applyRawConfig).toHaveBeenLastCalledWith(PUBLIC_CONFIG, { partial: true });
    });

    test('reports an unexpected failure to apply the public config again', async () => {
      vi.mocked(applyRawConfig).mockRejectedValue(new Error('Unexpected'));
      vi.mocked(getConfigErrors)
        .mockReturnValueOnce(['Private config error'])
        .mockReturnValueOnce(['Public config error']);

      await expect(loadPrivateConfig(createBackend('app_title: Private'))).resolves.toBe(false);
      // The errors of the private config file take precedence
      expect(cmsConfigErrors.current).toEqual(['Private config error']);
      expect(getConfigErrors).toHaveBeenCalledTimes(2);
    });

    test('lets the caller handle a request that has failed', async () => {
      const error = new Error('Unauthorized', { cause: { status: 401 } });

      await expect(loadPrivateConfig(createBackend(error))).rejects.toBe(error);
      expect(applyRawConfig).not.toHaveBeenCalled();
    });

    test('applies the public config again if the user signs out meanwhile', async () => {
      // Not after reading the file, nor after loading the parser, but after applying the file
      const isStale = vi
        .fn()
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(true);

      await expect(
        loadPrivateConfig(createBackend('app_title: Private'), { isStale }),
      ).resolves.toBe(false);
      expect(applyRawConfig).toHaveBeenCalledTimes(2);
      expect(applyRawConfig).toHaveBeenLastCalledWith(PUBLIC_CONFIG, { partial: true });
    });

    test('doesn’t show the errors in the file if the user signs out meanwhile', async () => {
      // Not after reading the file, nor after loading the parser, but once applying the file fails
      const isStale = vi
        .fn()
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(true);

      vi.mocked(applyRawConfig).mockRejectedValueOnce(new Error('Invalid'));

      await expect(
        loadPrivateConfig(createBackend('app_title: Private'), { isStale }),
      ).resolves.toBe(false);
      expect(applyRawConfig).toHaveBeenLastCalledWith(PUBLIC_CONFIG, { partial: true });
      expect(cmsConfigErrors.current).toEqual([]);
    });

    test('discards the file once the user has signed out', async () => {
      await expect(
        loadPrivateConfig(createBackend('app_title: Private'), { isStale: vi.fn(() => true) }),
      ).resolves.toBe(false);
      expect(applyRawConfig).not.toHaveBeenCalled();
    });
  });

  describe('resetPrivateConfig', () => {
    test('does nothing unless a private config file has been read', async () => {
      await resetPrivateConfig();

      expect(applyRawConfig).not.toHaveBeenCalled();
    });

    test('applies the public config again, and clears the errors', async () => {
      await loadPrivateConfig(createBackend('- a list'));
      vi.mocked(applyRawConfig).mockClear();

      await resetPrivateConfig();

      expect(applyRawConfig).toHaveBeenCalledExactlyOnceWith(PUBLIC_CONFIG, { partial: true });
      expect(cmsConfigErrors.current).toEqual([]);

      // Only once
      await resetPrivateConfig();

      expect(applyRawConfig).toHaveBeenCalledOnce();
    });
  });
});
