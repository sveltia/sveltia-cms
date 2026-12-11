import { beforeEach, describe, expect, test, vi } from 'vitest';

import { parseConfigText } from '$lib/services/config/loader';

import {
  CONFIG_FILE_PATHS_STORAGE_KEY,
  getCandidatePaths,
  isSameConfig,
  locateConfigFile,
  normalizeEnteredPath,
  readConfigFile,
  rememberConfigFilePath,
  STATIC_FOLDERS,
} from './locator';

const { mockStorage, mockGetActivePendingConfigText } = vi.hoisted(() => ({
  mockStorage: { get: vi.fn(), set: vi.fn() },
  mockGetActivePendingConfigText: vi.fn(),
}));

vi.mock('@sveltia/utils/storage', () => ({ LocalStorage: mockStorage }));
vi.mock('$lib/services/config/loader', async (importOriginal) => {
  const original = /** @type {typeof import('$lib/services/config/loader')} */ (
    await importOriginal()
  );

  return { ...original, parseConfigText: vi.fn(original.parseConfigText) };
});
vi.mock('$lib/services/config/pending', () => ({
  getActivePendingConfigText: mockGetActivePendingConfigText,
}));

const URL = 'https://example.com/admin/config.yml';
const TEXT = 'backend:\n  name: github\n';
const SOURCE = { url: URL, type: 'application/yaml', text: TEXT };

describe('getCandidatePaths()', () => {
  test('tries the path in each static folder, then with fewer folders', () => {
    const paths = getCandidatePaths(URL);

    expect(paths).toHaveLength(STATIC_FOLDERS.length * 2);
    expect(paths.slice(0, 4)).toEqual([
      'admin/config.yml',
      'public/admin/config.yml',
      'static/admin/config.yml',
      'src/admin/config.yml',
    ]);
    expect(paths[STATIC_FOLDERS.length]).toBe('config.yml');
    expect(paths).toContain('docs/.vuepress/public/admin/config.yml');
  });

  test('tries a path only once', () => {
    const paths = getCandidatePaths('https://example.com/public/admin/config.yml');

    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.filter((path) => path === 'public/admin/config.yml')).toHaveLength(1);
  });

  test('leaves out the leading folders of a deep path', () => {
    const paths = getCandidatePaths('https://example.com/a/b/repo/admin/config.yml');

    expect(paths[0]).toBe('repo/admin/config.yml');
    expect(paths).not.toContain('b/repo/admin/config.yml');
  });

  test('decodes the segments and drops those that can’t be followed', () => {
    expect(getCandidatePaths('https://example.com/%E7%AE%A1%E7%90%86/config.yml')[0]).toBe(
      '管理/config.yml',
    );
    expect(getCandidatePaths('https://example.com/%E0%A4%A/config.yml')[0]).toBe(
      '%E0%A4%A/config.yml',
    );
    expect(getCandidatePaths('https://example.com/a%2F..%2Fb/config.yml')[0]).toBe('config.yml');
    expect(getCandidatePaths('https://example.com/%2E%2E/config.yml')[0]).toBe('config.yml');
  });
});

describe('isSameConfig()', () => {
  beforeEach(() => {
    mockGetActivePendingConfigText.mockReturnValue(undefined);
  });

  test('accepts the same text or the same configuration written differently', () => {
    expect(isSameConfig(TEXT, SOURCE)).toBe(true);
    expect(isSameConfig('backend: { name: github }', SOURCE)).toBe(true);
  });

  test('accepts the pending configuration', () => {
    mockGetActivePendingConfigText.mockReturnValue('backend: { name: gitlab }');

    expect(isSameConfig('backend: { name: gitlab }', SOURCE)).toBe(true);
  });

  test('rejects another configuration or a broken file', () => {
    expect(isSameConfig('backend: { name: gitlab }', SOURCE)).toBe(false);
    expect(isSameConfig('backend: [', SOURCE)).toBe(false);
  });

  test('parses the served configuration only once', () => {
    const source = { ...SOURCE };

    expect(isSameConfig('backend: { name: github }', source)).toBe(true);
    expect(isSameConfig('backend: { name: gitlab }', source)).toBe(false);
    expect(vi.mocked(parseConfigText).mock.calls.filter(([text]) => text === TEXT)).toHaveLength(1);

    // Unless it has changed
    source.text = 'backend: { name: gitlab }\n';

    expect(isSameConfig('backend: { name: gitlab }', source)).toBe(true);
  });

  test('rejects any file when the served configuration can’t be parsed', () => {
    const source = { ...SOURCE, text: 'backend: [' };

    expect(isSameConfig('backend: { name: github }', source)).toBe(false);
    expect(isSameConfig('backend: { name: github }', source)).toBe(false);
  });
});

describe('rememberConfigFilePath()', () => {
  test('adds the path to those remembered', async () => {
    mockStorage.get.mockResolvedValue({ 'https://example.com/other.yml': 'other.yml' });

    await rememberConfigFilePath(URL, 'static/admin/config.yml');

    expect(mockStorage.set).toHaveBeenCalledWith(CONFIG_FILE_PATHS_STORAGE_KEY, {
      'https://example.com/other.yml': 'other.yml',
      [URL]: 'static/admin/config.yml',
    });
  });

  test('starts afresh when nothing usable is stored', async () => {
    mockStorage.get.mockResolvedValue('broken');
    await rememberConfigFilePath(URL, 'a.yml');

    expect(mockStorage.set).toHaveBeenLastCalledWith(CONFIG_FILE_PATHS_STORAGE_KEY, {
      [URL]: 'a.yml',
    });

    mockStorage.get.mockRejectedValue(new Error('unavailable'));
    await rememberConfigFilePath(URL, 'b.yml');

    expect(mockStorage.set).toHaveBeenLastCalledWith(CONFIG_FILE_PATHS_STORAGE_KEY, {
      [URL]: 'b.yml',
    });
  });

  test('ignores a storage failure', async () => {
    mockStorage.get.mockResolvedValue(null);
    mockStorage.set.mockRejectedValue(new Error('unavailable'));

    await expect(rememberConfigFilePath(URL, 'a.yml')).resolves.toBeUndefined();
  });
});

describe('normalizeEnteredPath()', () => {
  test('cleans up a path', () => {
    expect(normalizeEnteredPath(' /static/admin/config.yml/ ')).toBe('static/admin/config.yml');
    expect(normalizeEnteredPath('./././config.yml')).toBe('config.yml');
  });

  test('rejects an empty path or one leading out of the folder', () => {
    expect(normalizeEnteredPath('  ')).toBeUndefined();
    expect(normalizeEnteredPath('../config.yml')).toBeUndefined();
    expect(normalizeEnteredPath('a//config.yml')).toBeUndefined();
    expect(normalizeEnteredPath('a/./config.yml')).toBeUndefined();
  });
});

describe('readConfigFile()', () => {
  test('reads a file and tells whether it holds the served configuration', async () => {
    const fetchFileText = vi.fn().mockResolvedValue(TEXT);

    await expect(readConfigFile('a.yml', { source: SOURCE, fetchFileText })).resolves.toEqual({
      path: 'a.yml',
      text: TEXT,
      matched: true,
    });
    expect(fetchFileText).toHaveBeenCalledWith('a.yml');
  });

  test('returns nothing for a missing or unreadable file', async () => {
    await expect(
      readConfigFile('a.yml', {
        source: SOURCE,
        fetchFileText: vi.fn().mockResolvedValue(undefined),
      }),
    ).resolves.toBeUndefined();
    await expect(
      readConfigFile('a.yml', {
        source: SOURCE,
        fetchFileText: vi.fn().mockRejectedValue(new Error('denied')),
      }),
    ).resolves.toBeUndefined();
  });
});

describe('locateConfigFile()', () => {
  /**
   * Create a file reader over the given files.
   * @param {Record<string, string>} files Files keyed by path.
   * @returns {import('vitest').Mock} Reader.
   */
  const createReader = (files) => vi.fn(async (path) => files[path]);

  beforeEach(() => {
    mockStorage.get.mockResolvedValue({});
    mockGetActivePendingConfigText.mockReturnValue(undefined);
  });

  test('reads the remembered path first', async () => {
    mockStorage.get.mockResolvedValue({ [URL]: 'site/cms.yml' });

    const fetchFileText = createReader({ 'site/cms.yml': 'other: 1' });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toEqual({
      path: 'site/cms.yml',
      text: 'other: 1',
      matched: false,
      remembered: true,
    });
    expect(fetchFileText).toHaveBeenCalledTimes(1);
  });

  test('ignores a remembered path leading out of the folder', async () => {
    mockStorage.get.mockResolvedValue({ [URL]: '../../secret.yml' });

    const fetchFileText = createReader({ 'static/admin/config.yml': TEXT });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'static/admin/config.yml',
    });
    expect(fetchFileText).not.toHaveBeenCalledWith('../../secret.yml');
  });

  test('looks at the likely paths when the remembered file is gone', async () => {
    mockStorage.get.mockResolvedValue({ [URL]: 'site/cms.yml' });

    const fetchFileText = createReader({ 'static/admin/config.yml': TEXT });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'static/admin/config.yml',
      matched: true,
    });
  });

  test('prefers a matching file to an earlier one that doesn’t match', async () => {
    const fetchFileText = createReader({
      'public/admin/config.yml': 'other: 1',
      'static/config.yml': TEXT,
    });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'static/config.yml',
      matched: true,
    });
  });

  test('reads the paths a few at a time, stopping at the first match', async () => {
    const fetchFileText = createReader({ 'public/admin/config.yml': TEXT });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'public/admin/config.yml',
      matched: true,
    });
    // The source of a build copy is looked for in `static`
    expect(fetchFileText.mock.calls.map(([path]) => path)).toEqual([
      ...getCandidatePaths(URL).slice(0, 6),
      'static/admin/config.yml',
    ]);
  });

  test('takes the first match in the order of the paths, whichever is read first', async () => {
    /** @type {Record<string, number>} */
    const delays = { 'src/admin/config.yml': 20, 'docs/admin/config.yml': 0 };

    const fetchFileText = vi.fn(
      (path) =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(path in delays ? TEXT : undefined);
          }, delays[path] ?? 0);
        }),
    );

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'src/admin/config.yml',
    });
  });

  test('reads the next batch of paths when none matches', async () => {
    const fetchFileText = createReader({ 'docs/.vuepress/public/admin/config.yml': TEXT });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'docs/.vuepress/public/admin/config.yml',
      matched: true,
    });
    expect(fetchFileText).toHaveBeenCalledTimes(12);
  });

  test('remembers where a matching file is found', async () => {
    mockStorage.get.mockResolvedValue({ 'https://example.com/other.yml': 'other.yml' });

    const fetchFileText = createReader({ 'static/admin/config.yml': TEXT });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      remembered: true,
    });

    expect(mockStorage.set).toHaveBeenCalledWith(CONFIG_FILE_PATHS_STORAGE_KEY, {
      'https://example.com/other.yml': 'other.yml',
      [URL]: 'static/admin/config.yml',
    });
  });

  test('prefers the source in `static` to its build copy in `public`', async () => {
    const fetchFileText = createReader({
      'public/admin/config.yml': TEXT,
      'static/admin/config.yml': TEXT,
    });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'static/admin/config.yml',
      matched: true,
    });
  });

  test('remembers the source in `static` even if it has changed since it was built', async () => {
    const fetchFileText = createReader({
      'public/admin/config.yml': TEXT,
      'static/admin/config.yml': 'other: 1',
    });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'static/admin/config.yml',
      matched: false,
      remembered: true,
    });
  });

  test('falls back to the first file found', async () => {
    const fetchFileText = createReader({
      'public/admin/config.yml': 'other: 1',
      'static/config.yml': 'other: 2',
    });

    await expect(locateConfigFile({ source: SOURCE, fetchFileText })).resolves.toMatchObject({
      path: 'public/admin/config.yml',
      matched: false,
    });
    expect((await locateConfigFile({ source: SOURCE, fetchFileText }))?.remembered).toBeUndefined();
    // A file that doesn’t match isn’t remembered, as a matching one may turn up later
    expect(mockStorage.set).not.toHaveBeenCalled();
  });

  test('returns nothing when no file is found', async () => {
    await expect(
      locateConfigFile({ source: SOURCE, fetchFileText: createReader({}) }),
    ).resolves.toBeUndefined();
  });
});
