import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getOrigin, markOrigins } from '$lib/services/config/editor/migration/origins';

import { cloneConfig, openConfigFile, openConfigFileAt, prepareConfigFile } from './session';

const {
  mockBackend,
  mockGetConfigEditBlocker,
  mockLocateConfigFile,
  mockReadConfigFile,
  mockGetSingleConfigFileSource,
  mockTomlLoad,
} = vi.hoisted(() => ({
  mockBackend: { current: /** @type {any} */ (undefined) },
  mockGetConfigEditBlocker: vi.fn(),
  mockLocateConfigFile: vi.fn(),
  mockReadConfigFile: vi.fn(),
  mockGetSingleConfigFileSource: vi.fn(),
  mockTomlLoad: vi.fn(),
}));

vi.mock('$lib/services/backends', () => ({ backend: mockBackend }));
vi.mock('$lib/services/config/editor/blocker', () => ({
  getConfigEditBlocker: mockGetConfigEditBlocker,
}));
vi.mock('$lib/services/config/locator', () => ({
  locateConfigFile: mockLocateConfigFile,
  readConfigFile: mockReadConfigFile,
}));
vi.mock('$lib/services/config/source', () => ({
  getSingleConfigFileSource: mockGetSingleConfigFileSource,
}));
vi.mock('$lib/services/contents/file/toml', async (importOriginal) => {
  const original = /** @type {any} */ (await importOriginal());

  return {
    tomlLibrary: {
      ...original.tomlLibrary,
      load: mockTomlLoad.mockImplementation(original.tomlLibrary.load),
    },
  };
});

const SOURCE = {
  url: 'https://example.com/admin/config.yml',
  type: 'application/yaml',
  text: 'backend: { name: github }',
};

const FILE = { path: 'static/admin/config.yml', text: '# Note\na: 1\n', matched: true };

describe('cloneConfig()', () => {
  test('copies plain objects and arrays, and keeps other objects', () => {
    const date = new Date();
    const config = { a: [{ b: 1 }], c: date, d: Object.create(null), e: null };
    const copy = cloneConfig(config);

    expect(copy).toEqual(config);
    expect(copy).not.toBe(config);
    expect(copy.a).not.toBe(config.a);
    expect(copy.a[0]).not.toBe(config.a[0]);
    expect(copy.c).toBe(date);
    expect(copy.d).toBe(config.d);
  });

  test('keeps the ID given to an object by markOrigins()', () => {
    const config = markOrigins({ collections: [{ name: 'posts', fields: [{ name: 'title' }] }] });
    const copy = cloneConfig(config);

    expect(getOrigin(copy.collections[0])).toBe(getOrigin(config.collections[0]));
    expect(getOrigin(copy.collections[0].fields[0])).toBe(
      getOrigin(config.collections[0].fields[0]),
    );
  });
});

describe('prepareConfigFile()', () => {
  test('reads a YAML file', async () => {
    await expect(prepareConfigFile(SOURCE, FILE)).resolves.toEqual({
      status: 'ready',
      source: SOURCE,
      file: FILE,
      config: { a: 1 },
      hasComments: true,
    });
  });

  test('leaves a YAML file with aliases alone', async () => {
    const file = { ...FILE, text: 'a: &x 1\nb: *x\n' };

    await expect(prepareConfigFile(SOURCE, file)).resolves.toEqual({
      status: 'aliases',
      source: SOURCE,
      file,
    });
  });

  test('reports a file that can’t be read', async () => {
    const file = { ...FILE, text: '[1]' };

    await expect(prepareConfigFile(SOURCE, file)).resolves.toEqual({
      status: 'invalid',
      source: SOURCE,
      file,
    });
  });

  test('reads a TOML or JSON file', async () => {
    const tomlSource = { ...SOURCE, type: 'application/toml' };
    const tomlFile = { ...FILE, text: 'a = "b"\n' };

    await expect(prepareConfigFile(tomlSource, tomlFile)).resolves.toMatchObject({
      status: 'ready',
      config: { a: 'b' },
      hasComments: false,
    });
    expect(mockTomlLoad).toHaveBeenCalled();

    // An alias-like text isn’t looked at in JSON
    const jsonSource = { ...SOURCE, type: 'application/json' };
    const jsonFile = { ...FILE, text: '{ "a": "*x" }' };

    await expect(prepareConfigFile(jsonSource, jsonFile)).resolves.toMatchObject({
      status: 'ready',
      config: { a: '*x' },
    });
  });

  test('reports a TOML library that can’t be loaded', async () => {
    const tomlSource = { ...SOURCE, type: 'application/toml' };

    mockTomlLoad.mockRejectedValueOnce(new Error('offline'));

    await expect(prepareConfigFile(tomlSource, FILE)).resolves.toEqual({
      status: 'load_failed',
      source: tomlSource,
      file: FILE,
    });
  });
});

describe('openConfigFile()', () => {
  beforeEach(() => {
    mockBackend.current = { fetchFileText: vi.fn() };
    mockGetConfigEditBlocker.mockReturnValue(undefined);
    mockGetSingleConfigFileSource.mockReturnValue(SOURCE);
  });

  test('tells why the configuration can’t be edited', async () => {
    mockGetConfigEditBlocker.mockReturnValue('manual_config');

    await expect(openConfigFile()).resolves.toEqual({
      status: 'blocked',
      blocker: 'manual_config',
    });
    expect(mockLocateConfigFile).not.toHaveBeenCalled();
  });

  test('finds and reads the file', async () => {
    mockLocateConfigFile.mockResolvedValue(FILE);

    await expect(openConfigFile()).resolves.toMatchObject({ status: 'ready', file: FILE });
    expect(mockLocateConfigFile).toHaveBeenCalledWith({
      source: SOURCE,
      fetchFileText: mockBackend.current.fetchFileText,
    });
  });

  test('tells the file wasn’t found', async () => {
    mockLocateConfigFile.mockResolvedValue(undefined);

    await expect(openConfigFile()).resolves.toEqual({ status: 'not_found', source: SOURCE });
  });
});

describe('openConfigFileAt()', () => {
  beforeEach(() => {
    mockBackend.current = { fetchFileText: vi.fn() };
  });

  test('reads the file at the entered path', async () => {
    mockReadConfigFile.mockResolvedValue(FILE);

    await expect(openConfigFileAt(SOURCE, FILE.path)).resolves.toMatchObject({
      status: 'ready',
      file: FILE,
    });
    expect(mockReadConfigFile).toHaveBeenCalledWith(FILE.path, {
      source: SOURCE,
      fetchFileText: mockBackend.current.fetchFileText,
    });
  });

  test('tells there is no file at the path', async () => {
    mockReadConfigFile.mockResolvedValue(undefined);

    await expect(openConfigFileAt(SOURCE, 'a.yml')).resolves.toEqual({
      status: 'not_found',
      source: SOURCE,
      path: 'a.yml',
    });
  });
});
