import { describe, expect, test, vi } from 'vitest';

import { createFileReaders } from './readers';

const { mockReadFile, mockReadFileIfExists, mockListFilePaths } = vi.hoisted(() => ({
  mockReadFile: vi.fn(),
  mockReadFileIfExists: vi.fn(),
  mockListFilePaths: vi.fn(),
}));

vi.mock('$lib/services/backends/fs/shared/scan', () => ({
  listFilePaths: mockListFilePaths,
}));

vi.mock('$lib/services/backends/root-dir', () => ({
  /**
   * Get the path of a file from the repository root.
   * @param {string} path Path.
   * @returns {string} Path.
   */
  toRepoPath: (path) => `site/${path}`,
}));

vi.mock('$lib/services/backends/fs/shared/handles', () => ({
  readFile: mockReadFile,
  readFileIfExists: mockReadFileIfExists,
}));

const rootDirHandle = /** @type {FileSystemDirectoryHandle} */ ({});
const asset = /** @type {any} */ ({ path: 'static/a.png' });

describe('createFileReaders()', () => {
  test('reads the files under the current root directory handle', async () => {
    const file = new File(['a'], 'a.png');

    mockReadFile.mockResolvedValue(file);
    mockReadFileIfExists.mockResolvedValue(new File(['app_title: Acme'], 'config.yml'));

    const { fetchBlob, fetchFileText } = createFileReaders(() => rootDirHandle);

    await expect(fetchBlob(asset)).resolves.toBe(file);
    expect(mockReadFile).toHaveBeenCalledWith(rootDirHandle, 'static/a.png');
    await expect(fetchFileText('cms/config.yml')).resolves.toBe('app_title: Acme');
    expect(mockReadFileIfExists).toHaveBeenCalledWith(rootDirHandle, 'cms/config.yml');

    mockReadFileIfExists.mockResolvedValue(undefined);
    await expect(fetchFileText('cms/missing.yml')).resolves.toBeUndefined();
  });

  test('lists the files under the current root directory handle', async () => {
    mockListFilePaths.mockResolvedValue(['a.md']);

    const { fetchFilePaths } = createFileReaders(() => rootDirHandle);

    await expect(fetchFilePaths()).resolves.toEqual(['site/a.md']);
    expect(mockListFilePaths).toHaveBeenCalledWith(rootDirHandle);
  });

  test('reads nothing without a root directory handle', async () => {
    const { fetchBlob, fetchFileText, fetchFilePaths } = createFileReaders(() => undefined);

    await expect(fetchBlob(asset)).rejects.toThrow('Root directory handle is not available');
    await expect(fetchFileText('cms/config.yml')).resolves.toBeUndefined();
    await expect(fetchFilePaths()).rejects.toThrow('Root directory handle is not available');
    expect(mockListFilePaths).not.toHaveBeenCalled();
    expect(mockReadFile).not.toHaveBeenCalled();
    expect(mockReadFileIfExists).not.toHaveBeenCalled();
  });
});
