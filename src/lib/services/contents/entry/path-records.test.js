import { beforeEach, describe, expect, test, vi } from 'vitest';

import { recordSitePaths } from '$lib/services/contents/entry/path-records';
import { refreshPermalinks } from '$lib/services/contents/entry/permalink';
import { addRedirectAliases } from '$lib/services/contents/entry/redirects';

vi.mock('$lib/services/contents/entry/permalink', () => ({ refreshPermalinks: vi.fn() }));
vi.mock('$lib/services/contents/entry/redirects', () => ({ addRedirectAliases: vi.fn() }));

describe('Test recordSitePaths()', () => {
  const collection = /** @type {any} */ ({ name: 'posts' });
  const originalEntry = /** @type {any} */ ({ id: 'original' });
  const entry = /** @type {any} */ ({ id: 'edited' });
  const aliasedEntry = /** @type {any} */ ({ id: 'aliased' });
  const finalEntry = /** @type {any} */ ({ id: 'final' });
  const defaultContent = { title: 'Hello' };

  beforeEach(() => {
    vi.mocked(addRedirectAliases).mockReturnValue(aliasedEntry);
    vi.mocked(refreshPermalinks).mockReturnValue(finalEntry);
  });

  test('adds the previous path, then the current one', () => {
    const args = { collection, isIndexFile: true, defaultContent };

    expect(recordSitePaths({ ...args, originalEntry, entry })).toBe(finalEntry);
    expect(addRedirectAliases).toHaveBeenCalledExactlyOnceWith({ ...args, originalEntry, entry });
    expect(refreshPermalinks).toHaveBeenCalledExactlyOnceWith({ ...args, entry: aliasedEntry });
  });

  test('leaves the previous path out on request', () => {
    recordSitePaths({ collection, originalEntry, entry, recordRedirects: false });

    expect(addRedirectAliases).not.toHaveBeenCalled();
    expect(refreshPermalinks).toHaveBeenCalledExactlyOnceWith({
      collection,
      isIndexFile: false,
      entry,
      defaultContent: undefined,
    });
  });
});
