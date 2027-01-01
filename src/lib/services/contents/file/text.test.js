import { beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { clearLoadedFiles, setLoadedFiles } from '$lib/services/backends/git/shared/loaded-files';
import { readFileText } from '$lib/services/contents/file/text';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));

describe('readFileText()', () => {
  const fetchFileText = vi.fn();
  /**
   * Create a file cache holding the given file.
   * @param {any} [file] Cached file.
   * @returns {any} Cache.
   */
  const createCache = (file) => ({ get: vi.fn(async () => file) });

  beforeEach(() => {
    clearLoadedFiles();
    fetchFileText.mockResolvedValue('fetched');
    /** @type {any} */ (backend).current = { isGit: true, fetchFileText };
  });

  test('uses the cached text of the version this tab has loaded', async () => {
    setLoadedFiles([{ path: 'a.md', sha: 'loaded' }]);

    expect(await readFileText('a.md', createCache({ sha: 'loaded', text: 'cached' }))).toBe(
      'cached',
    );
    expect(fetchFileText).not.toHaveBeenCalled();
  });

  test('reads the file from the backend if another tab has cached another version', async () => {
    setLoadedFiles([{ path: 'a.md', sha: 'loaded' }]);

    expect(await readFileText('a.md', createCache({ sha: 'other', text: 'cached' }))).toBe(
      'fetched',
    );
    expect(fetchFileText).toHaveBeenCalledWith('a.md', { working: true });
  });

  test('reads the file from the backend if neither version is known', async () => {
    expect(await readFileText('a.md', createCache({ text: 'cached' }))).toBe('fetched');
  });

  test('reads the file from the backend if it isn’t cached', async () => {
    setLoadedFiles([{ path: 'a.md', sha: 'loaded' }]);

    expect(await readFileText('a.md', createCache())).toBe('fetched');
    expect(await readFileText('a.md')).toBe('fetched');
  });

  test('reads the files of a local repository rather than the cache', async () => {
    /** @type {any} */ (backend).current = { isGit: false, fetchFileText };

    expect(await readFileText('a.md', createCache({ text: 'cached' }))).toBe('fetched');
  });

  test('returns nothing if the file can’t be read', async () => {
    /** @type {any} */ (backend).current = undefined;

    expect(await readFileText('a.md')).toBeUndefined();
  });
});
