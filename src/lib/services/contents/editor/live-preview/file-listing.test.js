import { beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { dataGeneration, repositoryHead } from '$lib/services/backends/git/shared/head';
import { cmsConfig } from '$lib/services/config';
import { listRepositoryFiles } from '$lib/services/contents/editor/live-preview/file-listing';
import { getStorePaths } from '$lib/services/contents/editor/live-preview/saved-files';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: {} } }));
vi.mock('$lib/services/contents/editor/live-preview/saved-files', () => ({
  getStorePaths: vi.fn(() => new Set(['a.md'])),
}));

const fetchFilePaths = vi.fn();

beforeEach(() => {
  dataGeneration.current += 1;
  repositoryHead.current = 'abc';
  cmsConfig.current = /** @type {any} */ ({ backend: {} });
  /** @type {any} */ (backend).current = { name: 'github', fetchFilePaths };
  fetchFilePaths.mockReset().mockResolvedValue(['a.md', 'src/b.js', '.git/config', 'x/.git/y']);
});

describe('listRepositoryFiles()', () => {
  test('lists every path but Git’s own, along with what the stores know', async () => {
    expect(await listRepositoryFiles()).toEqual({
      paths: ['a.md', 'src/b.js'],
      known: new Set(['a.md']),
      complete: true,
    });
    expect(fetchFilePaths).toHaveBeenCalledWith('abc');
    expect(getStorePaths).toHaveBeenCalled();
  });

  test('isn’t complete with a root directory', async () => {
    cmsConfig.current = /** @type {any} */ ({ backend: { root_dir: 'site' } });

    expect((await listRepositoryFiles())?.complete).toBe(false);
  });

  test('shares requests, and keeps the result for the commit', async () => {
    const [first, second] = await Promise.all([listRepositoryFiles(), listRepositoryFiles()]);

    expect(second).toBe(first);
    expect(await listRepositoryFiles()).toBe(first);
    expect(fetchFilePaths).toHaveBeenCalledOnce();

    repositoryHead.current = 'def';
    await listRepositoryFiles();
    expect(fetchFilePaths).toHaveBeenLastCalledWith('def');

    dataGeneration.current += 1;
    await listRepositoryFiles();
    expect(fetchFilePaths).toHaveBeenCalledTimes(3);
  });

  test('keeps it for the session without commits', async () => {
    repositoryHead.current = '';
    await listRepositoryFiles();
    await listRepositoryFiles();
    expect(fetchFilePaths).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  test('keeps a newer listing when an earlier one fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    /**
     * Fail the first request.
     * @type {(reason: Error) => void}
     */
    let reject = () => {};

    fetchFilePaths.mockReturnValueOnce(
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
    );

    const first = listRepositoryFiles();

    repositoryHead.current = 'def';

    const second = listRepositoryFiles();

    reject(new Error('No'));
    expect(await first).toBeUndefined();
    expect(listRepositoryFiles()).toBe(second);
    log.mockRestore();
  });

  test('gives nothing if the list can’t be fetched, and tries again next time', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    fetchFilePaths.mockRejectedValueOnce(new Error('No'));
    expect(await listRepositoryFiles()).toBeUndefined();
    expect(log).toHaveBeenCalled();
    expect((await listRepositoryFiles())?.complete).toBe(true);

    /** @type {any} */ (backend).current = {};
    repositoryHead.current = 'ghi';
    expect(await listRepositoryFiles()).toBeUndefined();
    log.mockRestore();
  });
});
