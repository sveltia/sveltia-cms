import { describe, expect, test, vi } from 'vitest';

import { fileCacheRevision } from '$lib/services/backends/file-cache-revision';
import { allEntries } from '$lib/services/contents';
import { getRendererClient } from '$lib/services/contents/editor/live-preview/client';

vi.mock('$lib/services/contents/editor/live-preview/saved-files', () => ({
  getFileListState: vi.fn(),
  getRepositoryFileList: vi.fn(),
  getSavedEntryFiles: vi.fn(),
  readRepositoryAssets: vi.fn(),
  readRepositoryFiles: vi.fn(),
}));

vi.mock('$lib/services/contents/editor/live-preview/worker-client', () => ({
  createRendererClient: vi.fn((args) => ({ args })),
}));

describe('getRendererClient()', () => {
  test('reuses the client of a worker', () => {
    const client = getRendererClient('/a.js');

    expect(getRendererClient('/a.js')).toBe(client);
    expect(getRendererClient('/b.js')).not.toBe(client);
  });

  test('reads the files again once the entries or the file cache change', () => {
    const { args } = /** @type {any} */ (getRendererClient('/c.js'));
    const [entries, revision] = args.getSavedState();

    allEntries.current = [];
    fileCacheRevision.current += 1;

    const [nextEntries, nextRevision] = args.getSavedState();

    expect(nextEntries).not.toBe(entries);
    expect(nextRevision).toBe(revision + 1);
  });
});
