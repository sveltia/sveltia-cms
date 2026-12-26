import { beforeEach, describe, expect, test, vi } from 'vitest';

import { endOfflineSession, startOfflineSession } from '$lib/services/backends/offline-session';

import {
  checkConfigBeforeSave,
  ConfigFileConflictError,
  getSaveErrorMessage,
  saveConfig,
  saveConfigFile,
} from './save';

const {
  mockBackend,
  mockRememberConfigFilePath,
  mockStorePendingConfig,
  mockValidateConfig,
  mockSerializeConfig,
} = vi.hoisted(() => ({
  mockBackend: { current: /** @type {any} */ (undefined) },
  mockRememberConfigFilePath: vi.fn(),
  mockStorePendingConfig: vi.fn(),
  mockValidateConfig: vi.fn(),
  mockSerializeConfig: vi.fn(),
}));

vi.mock('$lib/services/backends', () => ({ backend: mockBackend }));
vi.mock('$lib/services/config/locator', () => ({
  rememberConfigFilePath: mockRememberConfigFilePath,
}));
vi.mock('$lib/services/config/pending', () => ({ storePendingConfig: mockStorePendingConfig }));
vi.mock('$lib/services/config/editor/validate', () => ({ validateConfig: mockValidateConfig }));
vi.mock('$lib/services/config/editor/format', () => ({ serializeConfig: mockSerializeConfig }));
vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key) }));

const SOURCE = {
  url: 'https://example.com/admin/config.yml',
  type: 'application/yaml',
  text: 'served',
};

const ARGS = { source: SOURCE, path: 'static/admin/config.yml', baseText: 'base', text: 'new' };

describe('saveConfigFile()', () => {
  beforeEach(() => {
    mockBackend.current = {
      isGit: true,
      fetchFileText: vi.fn().mockResolvedValue('base'),
      commitChanges: vi.fn().mockResolvedValue({}),
    };
  });

  test('waits for a session started offline to be verified', async () => {
    startOfflineSession(async () => false);
    await expect(saveConfigFile(ARGS)).rejects.toThrow('The session has been started offline.');
    expect(mockBackend.current.commitChanges).not.toHaveBeenCalled();
    endOfflineSession();
  });

  test('commits the file and keeps it until it’s deployed with a Git backend', async () => {
    await saveConfigFile(ARGS);

    expect(mockBackend.current.fetchFileText).toHaveBeenCalledWith('static/admin/config.yml');
    expect(mockBackend.current.commitChanges).toHaveBeenCalledWith(
      [{ action: 'update', path: 'static/admin/config.yml', data: 'new' }],
      { commitType: 'updateConfig' },
    );
    expect(mockRememberConfigFilePath).toHaveBeenCalledWith(SOURCE.url, 'static/admin/config.yml');
    expect(mockStorePendingConfig).toHaveBeenCalledWith({
      url: SOURCE.url,
      baseText: 'served',
      repoText: 'base',
      text: 'new',
    });
  });

  test('commits other files along with it, with the configuration last', async () => {
    const changes = [/** @type {const} */ ({ action: 'update', path: 'content/a.md', data: 'a' })];
    const commit = { sha: 'abc', files: {} };

    mockBackend.current.commitChanges.mockResolvedValue(commit);

    await expect(saveConfigFile({ ...ARGS, changes })).resolves.toBe(commit);
    expect(mockBackend.current.commitChanges).toHaveBeenCalledWith(
      [...changes, { action: 'update', path: 'static/admin/config.yml', data: 'new' }],
      { commitType: 'updateConfig' },
    );
  });

  test('doesn’t keep the file with the local backend', async () => {
    mockBackend.current.isGit = false;

    await saveConfigFile(ARGS);

    expect(mockBackend.current.commitChanges).toHaveBeenCalled();
    expect(mockStorePendingConfig).not.toHaveBeenCalled();
  });

  test('refuses to overwrite a file changed in the meantime', async () => {
    mockBackend.current.fetchFileText.mockResolvedValue('changed');

    await expect(saveConfigFile(ARGS)).rejects.toThrow(ConfigFileConflictError);
    expect(mockBackend.current.commitChanges).not.toHaveBeenCalled();

    delete mockBackend.current.fetchFileText;

    await expect(saveConfigFile(ARGS)).rejects.toThrow(
      'The configuration file has changed since it was read.',
    );
  });
});

describe('checkConfigBeforeSave()', () => {
  test('tells what to do next', async () => {
    mockValidateConfig.mockResolvedValue({ errors: [], warnings: ['w'] });

    expect(await checkConfigBeforeSave({ config: {}, hasComments: false })).toEqual({
      errors: [],
      next: 'save',
    });
    expect((await checkConfigBeforeSave({ config: {}, hasComments: true })).next).toBe('confirm');

    mockValidateConfig.mockResolvedValue({ errors: ['e'], warnings: [] });

    expect(await checkConfigBeforeSave({ config: {}, hasComments: true })).toEqual({
      errors: ['e'],
      next: 'none',
    });
  });
});

describe('saveConfig()', () => {
  beforeEach(() => {
    mockBackend.current = {
      isGit: false,
      fetchFileText: vi.fn().mockResolvedValue('base'),
      commitChanges: vi.fn().mockResolvedValue({}),
    };
  });

  test('writes the configuration in the format of its file', async () => {
    const config = { a: 1 };

    mockSerializeConfig.mockReturnValue('a: 1\n');

    await saveConfig({
      source: SOURCE,
      file: { path: 'static/admin/config.yml', text: 'base', matched: true },
      config,
    });

    expect(mockSerializeConfig).toHaveBeenCalledWith(config, {
      type: 'application/yaml',
      originalText: 'base',
    });
    expect(mockBackend.current.commitChanges).toHaveBeenCalledWith(
      [{ action: 'update', path: 'static/admin/config.yml', data: 'a: 1\n' }],
      { commitType: 'updateConfig' },
    );
  });
});

describe('getSaveErrorMessage()', () => {
  test('tells a conflict from another failure', () => {
    expect(getSaveErrorMessage(new ConfigFileConflictError())).toBe('config_editor.conflict');
    expect(getSaveErrorMessage(new Error('Network'))).toBe('config_editor.save_failed');
  });
});
